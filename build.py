#!/usr/bin/env python3
"""
Build the CAOSLab website from LaTeX, BibTeX and TOML sources.

    python3 build.py              build the site into _site/
    python3 build.py --serve      build, serve at http://localhost:8000, rebuild on changes
    python3 build.py --strict     exit with an error if there are warnings

Sources
    config.toml                   site settings, menu, PI, funding
    content/projects/*.tex        one LaTeX file per research project
    content/pages/*.tex           further pages written in LaTeX (e.g. join.tex)
    content/publications.bib      all lab publications (Publications page)
    content/references.bib        other works cited on project pages
    content/{people,software,teaching,news}.toml
    content/coauthors.toml        websites of co-authors (linked in author lists)
    content/macros.tex            LaTeX macros shared by all pages (and MathJax)
    templates/base.html           page layout
    static/                       CSS, JavaScript (interactive figures), fonts, images

Requires Python 3.11 or newer and nothing else.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import re
import shutil
import sys
import threading
import time
import tomllib
import urllib.parse
from collections import Counter, OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "lib"))

from bibtex import Entry, MONTH_NAMES, name_key, parse_bibtex, parse_name, split_names  # noqa: E402
from texhtml import (TexConverter, TexDocument, load_definitions, mathjax_macros,  # noqa: E402
                     plain_text, slugify, strip_comments)

CONTENT = ROOT / "content"
STATIC = ROOT / "static"
TEMPLATES = ROOT / "templates"

KIND_LABEL = OrderedDict([
    ("journal", "Journal"),
    ("conference", "Conference"),
    ("preprint", "Preprint"),
    ("thesis", "Thesis"),
    ("book", "Book"),
    ("other", "Other"),
])


def esc(s: str) -> str:
    return html.escape(str(s), quote=False)


def attr(s: str) -> str:
    return html.escape(str(s), quote=True)


class Site:
    def __init__(self, out: Path):
        self.out = out
        self.warnings: list[str] = []
        self.pages: list[str] = []          # written html paths (relative), for the sitemap
        self.built = dt.date.today().strftime("%-d %B %Y")

    # ------------------------------------------------------------------ util
    def warn(self, msg: str):
        if msg not in self.warnings:
            self.warnings.append(msg)

    def load_toml(self, path: Path) -> dict:
        if not path.exists():
            return {}
        with open(path, "rb") as fh:
            return tomllib.load(fh)

    # ------------------------------------------------------------------ load
    def load(self):
        self.config = self.load_toml(ROOT / "config.toml")
        self.site = self.config.get("site", {})
        self.aff = self.config.get("affiliation", {})
        self.pi = self.config.get("pi", {})
        self.people = self.load_toml(CONTENT / "people.toml")
        self.software = self.load_toml(CONTENT / "software.toml").get("package", [])
        self.teaching = self.load_toml(CONTENT / "teaching.toml")
        self.demos = self.load_toml(CONTENT / "demos.toml").get("demo", [])
        self.films = self.load_toml(CONTENT / "films.toml").get("film", [])
        self.news = self.load_toml(CONTENT / "news.toml").get("item", [])

        # LaTeX macros shared by every page
        macro_file = CONTENT / "macros.tex"
        self.shared_preamble = strip_comments(macro_file.read_text(encoding="utf-8")) if macro_file.exists() else ""
        self.conv = self.converter(source="bibliography/data")

        # bibliography
        self.pubs = self.read_bib(CONTENT / "publications.bib")
        self.refs = self.read_bib(CONTENT / "references.bib")
        self.bib = {e.key: e for e in self.refs}
        for e in self.pubs:
            if e.key in self.bib:
                self.warn(f"publications.bib: key '{e.key}' also in references.bib")
            self.bib[e.key] = e
        self.pubs.sort(key=lambda e: (-e.year, -e.month, e.order))
        self.pub_keys = {e.key for e in self.pubs}

        # lab members (for highlighting author names)
        self.member_keys: dict[tuple[str, str], str] = {}
        pi_name = self.pi.get("name", "")
        if pi_name:
            self.member_keys[self.person_key(pi_name)] = "pi"
        for group in ("member", "alumnus"):
            for p in self.people.get(group, []):
                self.member_keys.setdefault(self.person_key(p["name"]), "member")
        # lab members link to their entry on the People page, co-authors to their websites
        self.member_anchor: dict[tuple[str, str], str] = {}
        for group in ("member", "alumnus"):
            for p in self.people.get(group, []):
                self.member_anchor.setdefault(self.person_key(p["name"]), self.person_anchor(p["name"]))
        self.coauthors = self.load_toml(CONTENT / "coauthors.toml").get("person", [])
        self.person_links: dict[tuple[str, str], str] = {}
        for c in self.coauthors:
            if c.get("name") and c.get("url"):
                self.person_links[self.person_key(c["name"])] = c["url"]
            else:
                self.warn(f"coauthors.toml: entry without name or url: {c}")

        # projects
        self.projects = []
        for path in sorted((CONTENT / "projects").glob("*.tex")):
            if path.name.startswith("_"):
                continue  # templates and drafts
            doc = TexDocument(str(path), shared_preamble=self.shared_preamble)
            meta = doc.meta
            key = meta.get("key") or path.stem
            title_src = meta.get("title") or meta.get("title_tex") or path.stem
            self.projects.append({
                "key": key,
                "slug": path.stem,
                "path": path,
                "doc": doc,
                "title_src": title_src,
                "title": self.conv.inline(title_src),
                "summary": self.conv.inline(meta.get("summary", "")),
                "order": float(meta.get("order", 99)),
                "thumbnail": meta.get("thumbnail", ""),
                "collaborators": [c.strip() for c in meta.get("collaborators", "").split(";") if c.strip()],
                "software": [c.strip() for c in meta.get("software", "").split(";") if c.strip()],
            })
        self.projects.sort(key=lambda p: (p["order"], p["slug"]))
        self.project_by_key = {p["key"]: p for p in self.projects}
        for e in self.pubs:
            for k in e.projects:
                if k not in self.project_by_key:
                    self.warn(f"publications.bib: '{e.key}' has unknown project '{k}'")
        for p in self.projects:
            p["pubs"] = [e for e in self.pubs if p["key"] in e.projects]

    def read_bib(self, path: Path) -> list[Entry]:
        if not path.exists():
            return []
        entries = parse_bibtex(path.read_text(encoding="utf-8"),
                               warn=lambda m: self.warn(f"{path.name}: {m}"))
        seen = set()
        for e in entries:
            if e.key in seen:
                self.warn(f"{path.name}: duplicate key '{e.key}'")
            seen.add(e.key)
            if not e.get("title"):
                self.warn(f"{path.name}: '{e.key}' has no title")
            if not e.year:
                self.warn(f"{path.name}: '{e.key}' has no year")
        return entries

    def converter(self, source: str, **kw) -> TexConverter:
        conv = TexConverter(source_name=source, warn=self.warn, **kw)
        load_definitions(conv, self.shared_preamble)
        return conv

    @staticmethod
    def person_key(name: str) -> tuple[str, str]:
        parts = name.replace(".", " ").split()
        if not parts:
            return ("", "")
        return (name_key(parts[0])[:1], name_key(parts[-1]))

    @staticmethod
    def person_anchor(name: str) -> str:
        return "p-" + slugify(name)

    def person_html(self, name: str, root: str) -> str:
        """A person's name, linked to the People page (lab members) or their website."""
        key = self.person_key(name)
        if self.member_keys.get(key) == "member" and key in self.member_anchor:
            return f'<a href="{root}people.html#{self.member_anchor[key]}">{esc(name)}</a>'
        url = self.person_links.get(key)
        return f'<a href="{attr(url)}">{esc(name)}</a>' if url else esc(name)

    # ------------------------------------------------------------------ bib → html
    def tex(self, src: str) -> str:
        return self.conv.inline(src) if src else ""

    def author_list(self, e: Entry, field: str = "author") -> list[tuple[str, str, tuple]]:
        """[(display html, member class or '', person key)]"""
        out = []
        for raw in split_names(e.get(field)):
            if raw.strip().lower() == "others":
                out.append(("others", "", ("", "")))
                continue
            first, von, last, jr = parse_name(raw)
            disp = " ".join(x for x in (first, von, last) if x)
            if jr:
                disp += ", " + jr
            disp_html = self.tex(disp)
            first_plain = plain_text(self.tex(first))
            last_plain = plain_text(self.tex(last))
            key = (name_key(first_plain)[:1], name_key(last_plain))
            out.append((disp_html, self.member_keys.get(key, ""), key))
        return out

    def authors_html(self, e: Entry, root: str = "") -> str:
        names = []
        for disp, cls, key in self.author_list(e):
            if disp == "others":
                names.append("et al.")
                continue
            if cls == "member" and key in self.member_anchor:
                disp = f'<a class="au-link" href="{root}people.html#{self.member_anchor[key]}">{disp}</a>'
            elif not cls and key in self.person_links:
                disp = f'<a class="au-link" href="{attr(self.person_links[key])}">{disp}</a>'
            names.append(f'<span class="au-{cls}">{disp}</span>' if cls else disp)
        if len(names) <= 1:
            return "".join(names)
        if len(names) == 2:
            return f"{names[0]} and {names[1]}"
        return ", ".join(names[:-1]) + ", and " + names[-1]

    def last_names(self, e: Entry) -> str:
        lasts = []
        for raw in split_names(e.get("author") or e.get("editor")):
            _, von, last, _ = parse_name(raw)
            lasts.append(self.tex((von + " " + last).strip()))
        if not lasts:
            return "Anon."
        if len(lasts) == 1:
            return lasts[0]
        if len(lasts) == 2:
            return f"{lasts[0]} and {lasts[1]}"
        return f"{lasts[0]} et al."

    def pages_html(self, pages: str) -> str:
        pages = pages.replace("--", "–").replace("—", "–")
        if "–" in pages or "-" in pages:
            return "pp. " + esc(pages.replace("-", "–"))
        return "art. " + esc(pages)

    def venue_html(self, e: Entry, with_year: bool = True) -> str:
        t = e.type
        parts: list[str] = []
        if e.kind == "preprint" and (e.get("eprint") or "arxiv" in e.get("journal").lower()):
            if e.get("eprint"):
                cls = f" [{esc(e.get('primaryclass'))}]" if e.get("primaryclass") else ""
                parts.append(f"<em>arXiv preprint</em> arXiv:{esc(e.get('eprint'))}{cls}")
            else:
                parts.append(f"<em>{self.tex(e.get('journal'))}</em>")
        elif t == "article":
            parts.append(f"<em>{self.tex(e.get('journal'))}</em>")
            if e.get("volume"):
                parts.append("vol. " + self.tex(e.get("volume")))
            if e.get("number"):
                parts.append("no. " + self.tex(e.get("number")))
            if e.get("pages"):
                parts.append(self.pages_html(e.get("pages")))
        elif t in ("inproceedings", "conference", "incollection", "inbook"):
            parts.append(f"<em>{self.tex(e.get('booktitle'))}</em>")
            if e.get("series"):
                parts.append(self.tex(e.get("series")))
            if e.get("address"):
                parts.append(self.tex(e.get("address")))
            if e.get("pages"):
                parts.append(self.pages_html(e.get("pages")))
        elif t in ("phdthesis", "mastersthesis", "thesis"):
            kind = e.get("type") or ("PhD thesis" if t == "phdthesis" else "Master's thesis")
            parts.append(self.tex(kind))
            parts.append(self.tex(e.get("school")))
            if e.get("number"):
                parts.append(self.tex(e.get("number")))
        elif t == "book":
            parts.append(self.tex(e.get("publisher")))
            if e.get("address"):
                parts.append(self.tex(e.get("address")))
        else:
            for f in ("howpublished", "journal", "booktitle", "institution", "publisher"):
                if e.get(f):
                    parts.append(self.tex(e.get(f)))
                    break
        if with_year and e.get("year"):
            m = e.month
            parts.append((MONTH_NAMES[m] + " " if m else "") + esc(e.get("year")))
        text = ", ".join(p for p in parts if p)
        return text + "." if text else ""

    def primary_url(self, e: Entry) -> str:
        if e.get("doi"):
            return "https://doi.org/" + e.get("doi")
        if e.get("eprint") and "arxiv" in (e.get("archiveprefix") or "arxiv").lower():
            return "https://arxiv.org/abs/" + e.get("eprint")
        if e.get("arxiv"):
            return "https://arxiv.org/abs/" + e.get("arxiv")
        return e.get("url") or e.get("pdf") or ""

    def pub_links(self, e: Entry, root: str, bib_id: str) -> str:
        links = []
        if e.get("doi"):
            links.append(("DOI", "https://doi.org/" + e.get("doi")))
        arx = e.get("arxiv") or (e.get("eprint") if "arxiv" in (e.get("archiveprefix") or "arxiv").lower() else "")
        if arx:
            links.append(("arXiv", "https://arxiv.org/abs/" + arx))
        if e.get("pdf"):
            links.append(("PDF", e.get("pdf")))
        if e.get("url") and not e.get("doi"):
            links.append(("Web", e.get("url")))
        if e.get("code"):
            links.append(("Code", e.get("code")))
        for label in ("slides", "video", "poster"):
            if e.get(label):
                links.append((label.capitalize(), e.get(label)))
        out = [f'<a class="pub-link" href="{attr(u)}">{esc(lab)}</a>' for lab, u in links]
        out.append(f'<button type="button" class="pub-link bib-toggle" aria-expanded="false" '
                   f'aria-controls="{attr(bib_id)}">BibTeX</button>')
        return "".join(out)

    def bib_block(self, e: Entry, root: str, bib_id: str) -> str:
        return (f'<div class="bibtex" id="{attr(bib_id)}" hidden>'
                f'<pre><code>{esc(e.to_bibtex())}</code></pre>'
                f'<div class="bib-actions"><button type="button" class="copy-bib">Copy</button>'
                f'<a href="{root}bib/{attr(e.key)}.bib" download="{attr(e.key)}.bib">Download .bib</a></div></div>')

    def project_chips(self, e: Entry, root: str, exclude: str = "") -> str:
        chips = []
        for k in e.projects:
            p = self.project_by_key.get(k)
            if p and k != exclude:
                chips.append(f'<a class="pub-project" href="{root}projects/{p["slug"]}.html">{p["title"]}</a>')
        return "".join(chips)

    def pub_item(self, e: Entry, root: str, *, label: str = "", id_prefix: str = "",
                 compact: bool = False, exclude_project: str = "") -> str:
        title = self.tex(e.get("title"))
        url = self.primary_url(e)
        title_html = f'<a href="{attr(url)}">{title}</a>' if url else title
        anchor = id_prefix + e.key
        bib_id = "bib-" + anchor
        status = f'<p class="pub-status">{self.tex(e.get("status"))}.</p>' if e.get("status") else ""
        search = " ".join([plain_text(title), plain_text(self.authors_html(e)),
                           plain_text(self.venue_html(e)), e.key]).lower()
        data = (f' data-year="{e.year}" data-kind="{e.kind}" data-projects="{attr(" ".join(e.projects))}"'
                f' data-search="{attr(search)}"')
        lab = f'<span class="pub-num">[{label}]</span>' if label else ""
        if compact:
            return (f'<li class="pub compact" id="{attr(anchor)}"{data}>{lab}<div class="pub-main">'
                    f'<p class="pub-title">{title_html}</p>'
                    f'<p class="pub-meta">{self.authors_html(e, root)}. {self.venue_html(e)}</p></div></li>')
        chips = self.project_chips(e, root, exclude_project)
        return (f'<li class="pub" id="{attr(anchor)}"{data}>{lab}<div class="pub-main">'
                f'<p class="pub-title">{title_html}</p>'
                f'<p class="pub-authors">{self.authors_html(e, root)}</p>'
                f'<p class="pub-venue">{self.venue_html(e)}</p>{status}'
                f'<div class="pub-links">{self.pub_links(e, root, bib_id)}'
                f'{"<span class=pub-projects>" + chips + "</span>" if chips else ""}</div>'
                f'{self.bib_block(e, root, bib_id)}</div></li>')

    # ------------------------------------------------------------------ visuals
    def visual(self, name: str, opts: str = "", mode: str = "full", label: str = "") -> str:
        if not (STATIC / "js" / "visuals" / f"{name}.js").exists():
            self.warn(f"unknown visual '{name}' (expected static/js/visuals/{name}.js)")
        aria = f' aria-label="{attr(label)}"' if label else ""
        return (f'<div class="visual visual-{attr(name)} mode-{mode}" data-visual="{attr(name)}" '
                f'data-mode="{mode}" data-opts="{attr(opts)}"{aria}>'
                f'<noscript><p class="visual-fallback">This interactive figure needs JavaScript.</p></noscript></div>')

    # ------------------------------------------------------------------ page shell
    def nav_html(self, root: str, active: str) -> str:
        items = []
        for item in self.config.get("nav", []):
            href = item["href"]
            cur = ' aria-current="page"' if href == active else ""
            cls = ' class="nav-join"' if href == "join.html" else ""
            items.append(f'<li><a{cls} href="{root}{attr(href)}"{cur}>{esc(item["label"])}</a></li>')
        return "".join(items)

    def mathjax_head(self, macros: dict) -> str:
        cfg = {
            "tex": {
                "inlineMath": [["\\(", "\\)"]],
                "displayMath": [["\\[", "\\]"]],
                "processEscapes": False,
                "processEnvironments": True,
                "processRefs": True,
                "tags": "ams",
                "macros": macros,
            },
            "options": {"skipHtmlTags": ["script", "noscript", "style", "textarea", "pre", "code"]},
            # all font CSS up front: the interactive figures typeset labels after the page loads
            "chtml": {"matchFontHeight": False, "adaptiveCSS": False},
        }
        js = json.dumps(cfg, ensure_ascii=False).replace("</", "<\\/")
        src = os.environ.get("SITE_MATHJAX") or self.site.get("mathjax", "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml.js")
        return (f"<script>window.MathJax = {js};</script>\n"
                f'<script defer id="MathJax-script" src="{attr(src)}"></script>')

    def institution_link(self) -> str:
        name = esc(self.aff.get("institution", ""))
        url = self.aff.get("institution_url", "")
        return f'<a href="{attr(url)}">{name}</a>' if url and name else name

    def brand_logo(self) -> str:
        """The header logo, inlined from static/img/logo/header-logo.svg so CSS can colour it per theme."""
        f = ROOT / "static/img/logo/header-logo.svg"
        if not f.exists():
            return f'<span class="brand-name">{esc(self.site.get("short_name", "Lab"))}</span>'
        svg = f.read_text(encoding="utf-8").strip()
        return svg.replace(' xmlns="http://www.w3.org/2000/svg"', "", 1)

    def og_image(self) -> str:
        """Social preview card (absolute URL, so only when the site's URL is known)."""
        base_url = self.site.get("url", "").rstrip("/")
        if not base_url or not (ROOT / "static/img/og-image.png").exists():
            return ""
        alt = "CAOSLab logo: Control, Approximation and Optimization Systems Lab"
        return (f'<meta property="og:image" content="{attr(base_url)}/static/img/og-image.png">\n'
                '<meta property="og:image:width" content="1200">\n'
                '<meta property="og:image:height" content="630">\n'
                f'<meta property="og:image:alt" content="{attr(alt)}">\n'
                '<meta name="twitter:card" content="summary_large_image">')

    def faculty_link(self) -> str:
        name = esc(self.aff.get("faculty", ""))
        url = self.aff.get("faculty_url", "")
        return f'<a href="{attr(url)}">{name}</a>' if url and name else name

    def institution_logo(self, root: str) -> str:
        logo = self.aff.get("logo", "")
        if not logo:
            return ""
        if not (ROOT / logo).exists():
            self.warn(f"config.toml: logo {logo} not found")
            return ""
        name = attr(self.aff.get("institution", ""))
        url = self.aff.get("institution_url", "")
        img = f'<img src="{root}{attr(logo)}" alt="{name}" width="134" height="192">'
        inner = f'<a class="inst-logo" href="{attr(url)}" title="{name}">{img}</a>' if url else f'<span class="inst-logo">{img}</span>'
        return inner + '<span class="brand-sep" aria-hidden="true"></span>'

    def write_page(self, rel: str, title: str, content: str, *, active: str = "",
                   description: str = "", macros: dict | None = None, body_class: str = "",
                   source_note: str = ""):
        depth = rel.count("/")
        root = "../" * depth
        has_math = ('class="math ' in content or "\\(" in content
                    or 'data-mode="full"' in content or 'data-mode="hero"' in content)
        head_extra = self.mathjax_head(macros if macros is not None else mathjax_macros(self.conv)) if has_math else ""
        short = self.site.get("short_name", "Lab")
        page_title = f"{plain_text(title)} – {short}" if title else f"{short} – {self.site.get('title', '')}"
        base_url = self.site.get("url", "").rstrip("/")
        canonical = f"{base_url}/{rel}" if base_url else rel
        if rel == "index.html" and base_url:
            canonical = base_url + "/"
        tpl = (TEMPLATES / "base.html").read_text(encoding="utf-8")
        repo = self.site.get("repository", "")
        if not source_note:
            source_note = ("Built from LaTeX, BibTeX and TOML sources"
                           + (f' (<a href="{attr(repo)}">repository</a>).' if repo else "."))
        values = {
            "page_title": esc(page_title),
            "description": attr(description or self.site.get("description", "")),
            "canonical": attr(canonical),
            "root": root,
            "head_extra": head_extra,
            "body_class": body_class,
            "short_name": esc(short),
            "long_name": esc(self.site.get("title", "")),
            "nav": self.nav_html(root, active),
            "content": content,
            "faculty": esc(self.aff.get("faculty", "")),
            "institution": esc(self.aff.get("institution", "")),
            "institution_link": self.institution_link(),
            "faculty_link": self.faculty_link(),
            "brand_logo": self.brand_logo(),
            "og_image": self.og_image(),
            "institution_logo": self.institution_logo(root),
            "office": esc(self.aff.get("office", "")),
            "city": esc(self.aff.get("city", "")),
            "email": esc(self.pi.get("email", "")),
            "source_note": source_note,
            "built": esc(self.built),
            "stats_script": (f'<script defer src="{root}static/js/stats.js" {self.stats_attrs()}></script>'
                             if self.stats_attrs() else ""),
            "stats_note": ('<p>Visits are counted with <a href="https://www.goatcounter.com/">GoatCounter</a>, '
                           'without cookies.</p>' if self.stats_attrs() else ""),
        }
        page = re.sub(r"\{\{\s*(\w+)\s*\}\}", lambda m: values.get(m.group(1), ""), tpl)
        out = self.out / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(page, encoding="utf-8")
        self.pages.append(rel)

    # ------------------------------------------------------------------ helpers for pages
    def monogram(self, name: str, size: str = "") -> str:
        initials = "".join(w[0] for w in re.findall(r"[A-ZÀ-Ý][\w'-]*", name)[:2]) or name[:1]
        return f'<span class="monogram {size}" aria-hidden="true">{esc(initials)}</span>'

    def photo_or_monogram(self, name: str, photo: str, root: str, size: str = "") -> str:
        if photo and (ROOT / photo).exists():
            return f'<img class="portrait {size}" src="{root}{attr(photo)}" alt="{attr(name)}">'
        if photo:
            self.warn(f"photo not found: {photo}")
        return self.monogram(name, size)

    def project_meta(self, p: dict) -> tuple[int, str]:
        years = [e.year for e in p["pubs"] if e.year]
        if not years:
            span = ""
        elif min(years) == max(years):
            span = str(min(years))
        else:
            span = f"{min(years)}–{max(years)}"
        return len(p["pubs"]), span

    def thumb(self, p: dict, root: str) -> str:
        if not p["thumbnail"]:
            return ""
        return self.visual(p["thumbnail"], mode="thumb", label=f"Illustration: {plain_text(p['title'])}")

    # ------------------------------------------------------------------ pages
    def build_home(self):
        root = ""
        hero = f"""
<section class="hero">
  <div class="hero-text">
    <h1 class="hero-title">{esc(self.site.get('title', ''))}</h1>
    <p class="hero-affil">{self.faculty_link()}<br>{self.institution_link()}</p>
    <p class="hero-statement">We develop total positivity theory into a unifying framework for
    control, optimization and machine learning.</p>
  </div>
  <figure class="hero-figure">
    {self.visual("signchange", mode="hero", label="Animated signal and its smoothed output, with their numbers of sign changes")}
    <figcaption>\\(S^-(u)\\) counts the sign changes of a signal \\(u\\), marked by dots. A totally
    positive kernel \\(g\\) never adds sign changes: the output \\(y = g \\ast u\\) (below) has at most
    as many as the input (above), <span class="nowrap">\\(S^-(y) \\le S^-(u)\\).</span> Drag across the upper panel to draw
    your own input.</figcaption>
  </figure>
</section>
<aside class="openings" aria-labelledby="h-hiring">
  <div class="openings-text">
    <h2 id="h-hiring">We are hiring</h2>
    <p>There are open positions for MSc and PhD students. If our research interests you, get in touch.</p>
  </div>
  <a class="openings-cta" href="join.html">How to join the lab</a>
</aside>"""
        rows = []
        for p in self.projects:
            n, span = self.project_meta(p)
            rows.append(f"""
<li class="project-row">
  <a class="project-thumb" href="projects/{p['slug']}.html" tabindex="-1" aria-hidden="true">{self.thumb(p, root)}</a>
  <div class="project-text">
    <h3><a href="projects/{p['slug']}.html">{p['title']}</a></h3>
    <p>{p['summary']}</p>
    <p class="project-facts">{n} publication{'s' if n != 1 else ''}, {span}</p>
  </div>
</li>""")
        research = f"""
<section class="home-research" aria-labelledby="h-research">
  <div class="section-head"><h2 id="h-research">Research</h2>
  <a class="more" href="research.html">Research overview</a></div>
  <ul class="project-rows">{''.join(rows)}</ul>
</section>"""
        recent = "".join(self.pub_item(e, root, compact=True, id_prefix="recent-") for e in self.pubs[:6])
        news = "".join(
            f'<li><span class="news-date">{esc(it.get("date", ""))}</span>'
            f'<span class="news-text">{self.tex(it.get("text", ""))}</span></li>'
            for it in self.news[:6])
        cols = f"""
<div class="home-cols">
  <section aria-labelledby="h-recent">
    <div class="section-head"><h2 id="h-recent">Recent publications</h2>
    <a class="more" href="publications.html">All {len(self.pubs)} publications</a></div>
    <ol class="pubs compact-list">{recent}</ol>
  </section>
  <section aria-labelledby="h-news">
    <div class="section-head"><h2 id="h-news">News</h2></div>
    <ul class="news">{news}</ul>
  </section>
</div>"""
        pi = self.pi
        links = "".join(f'<li><a href="{attr(l["href"])}">{esc(l["label"])}</a></li>' for l in pi.get("links", []))
        pi_html = f"""
<section class="pi-block" aria-labelledby="h-pi">
  <div class="pi-photo">{self.photo_or_monogram(pi.get('name', ''), pi.get('photo', ''), root, 'large')}</div>
  <div class="pi-text">
    <h2 id="h-pi">{esc(pi.get('name', ''))}</h2>
    <p class="pi-position">{esc(pi.get('position', ''))}, principal investigator</p>
    <p>{self.tex(pi.get('bio', '').strip())}</p>
    <ul class="link-list"><li class="pi-email">{esc(pi.get('email', ''))}</li>{links}
    <li><a href="people.html">The team</a></li></ul>
  </div>
</section>"""
        self.write_page("index.html", "", hero + research + cols + pi_html, active="", body_class="home")

    def build_research(self):
        root = ""
        intro = f"""
<header class="page-head">
  <h1>Research</h1>
  <p class="lede">Our research spans control theory, mathematical optimization and machine
  learning. A common thread is total positivity: how linear maps act on the signs of
  signals, and which structure this reveals in dynamical systems and optimization
  problems.</p>
</header>"""
        blocks = []
        for p in self.projects:
            n, pspan = self.project_meta(p)
            collab = ", ".join(self.person_html(c, root) for c in p["collaborators"])
            blocks.append(f"""
<article class="project-block">
  <a class="project-visual" href="projects/{p['slug']}.html" tabindex="-1" aria-hidden="true">{self.thumb(p, root)}</a>
  <div class="project-text">
    <h2><a href="projects/{p['slug']}.html">{p['title']}</a></h2>
    <p>{p['summary']}</p>
    <dl class="facts">
      <div><dt>Publications</dt><dd>{n}, {pspan}</dd></div>
      {f'<div><dt>Collaborators</dt><dd>{collab}</dd></div>' if collab else ''}
    </dl>
    <p class="project-link"><a href="projects/{p['slug']}.html">Project page with interactive figure and all papers</a></p>
  </div>
</article>""")
        others = []
        for topic in self.config.get("other_topics", []):
            items = "".join(self.pub_item(self.bib[k], root, compact=True, id_prefix="other-")
                            for k in topic.get("keys", []) if k in self.bib)
            for k in topic.get("keys", []):
                if k not in self.bib:
                    self.warn(f"config.toml other_topics: unknown key '{k}'")
            others.append(f'<div class="topic"><h3>{esc(topic["title"])}</h3><ol class="pubs compact-list">{items}</ol></div>')
        further = (f'<section id="other-topics" class="further" aria-labelledby="h-other-topics"><h2 id="h-other-topics">Other topics</h2>'
                   f'<p class="section-note">Papers outside the main projects above.</p>'
                   f'<div class="topics">{"".join(others)}</div></section>') if others else ""
        funding = "".join(f'<li><span class="fund-name">{esc(f["name"])}</span> <span class="fund-years">{esc(f.get("years", ""))}</span></li>'
                          for f in self.config.get("funding", []))
        funding_html = (f'<section class="funding" aria-labelledby="h-funding"><h2 id="h-funding">Funding</h2>'
                        f'<ul class="fund-list">{funding}</ul></section>') if funding else ""
        content = intro + '<section class="projects" aria-label="Projects">' + "".join(blocks) + "</section>" + further + funding_html
        self.write_page("research.html", "Research", content, active="research.html",
                        description="Research projects of the lab.")

    def cite_resolver(self, numbers: dict, extra: list, page_key: str):
        def resolve(keys, pre, post, mode):
            parts = []
            for k in keys:
                if k not in self.bib:
                    self.warn(f"{page_key}: unknown citation key '{k}'")
                    parts.append((k, None))
                    continue
                if k not in numbers:
                    numbers[k] = len(numbers) + 1
                    extra.append(k)
                parts.append((k, numbers[k]))
            if mode in ("cite", "alp"):
                parts.sort(key=lambda kn: (kn[1] is None, kn[1] or 0))
            links = []
            for k, n in parts:
                if n is None:
                    links.append('<span class="cite missing">?</span>')
                else:
                    links.append(f'<a class="cite" href="#ref-{attr(k)}" data-ref="ref-{attr(k)}">{n}</a>')
            if mode in ("author", "textual", "year", "yearpar"):
                out = []
                for (k, n), link in zip(parts, links):
                    e = self.bib.get(k)
                    if not e:
                        out.append(link)
                        continue
                    if mode == "author":
                        out.append(self.last_names(e))
                    elif mode == "year":
                        out.append(esc(e.get("year")))
                    elif mode == "yearpar":
                        out.append("(" + esc(e.get("year")) + ")")
                    else:
                        out.append(f"{self.last_names(e)} [{link}{', ' + post if post else ''}]")
                return ", ".join(out)
            inner = ", ".join(links)
            if pre:
                inner = pre + " " + inner
            if post:
                inner += ", " + post
            if mode == "alp":
                return inner
            return f'<span class="cites">[{inner}]</span>'
        return resolve

    def asset_resolver(self, page_rel: str):
        depth = page_rel.count("/")
        root = "../" * depth

        def resolve(path: str, base_dir: str):
            base = Path(base_dir)
            cands = [base / path]
            if not Path(path).suffix:
                cands = [base / (path + ext) for ext in (".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp")]
            for c in cands:
                if c.exists() and c.suffix.lower() != ".pdf":
                    try:
                        rel = c.resolve().relative_to(CONTENT.resolve())
                    except ValueError:
                        self.warn(f"image outside content/: {c}")
                        return None
                    dest = self.out / "media" / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(c, dest)
                    return f"{root}media/{rel.as_posix()}"
            if (base / (path + ".pdf")).exists() or path.endswith(".pdf"):
                self.warn(f"{path}: PDF figures cannot be shown on the web; add an .svg or .png next to it")
            return None
        return resolve

    def software_card(self, pkg: dict, root: str, heading: str = "h3") -> str:
        papers = "".join(
            f'<li><a href="{root}publications.html#{attr(k)}">{self.tex(self.bib[k].get("title"))}</a></li>'
            for k in pkg.get("papers", []) if k in self.bib)
        links = [f'<a href="{attr(pkg["repository"])}">Source on GitHub</a>'] if pkg.get("repository") else []
        if pkg.get("package"):
            links.append(f'<a href="{attr(pkg["package"]["href"])}">{esc(pkg["package"]["label"])}</a>')
        lang = pkg.get("language", "").lower()
        install = pkg.get("install", "")
        install_html = (f'<pre class="install"><code>{esc(install)}</code></pre>'
                        if install and (" " in install and len(install) < 60 and not install.endswith(".")) else
                        f'<p class="install-note">{esc(install)}</p>' if install else "")
        example = pkg.get("example", "").strip("\n")
        proj = self.project_by_key.get(pkg.get("project", ""))
        return f"""
<article class="package" id="{attr(pkg['key'])}">
  <header class="pkg-head">
    <{heading} class="pkg-name">{esc(pkg['name'])}</{heading}>
    <p class="pkg-tagline">{esc(pkg.get('tagline', ''))}<span class="pkg-lang">{esc(pkg.get('language', ''))}</span></p>
  </header>
  <div class="pkg-body">
    <div class="pkg-main">
      <p>{self.tex(pkg.get('description', '').strip())}</p>
      {install_html}
      {f'<pre class="example"><code class="language-{attr(lang)}">{esc(example)}</code></pre>' if example else ''}
    </div>
    <aside class="pkg-side">
      <ul class="link-list">{''.join(f'<li>{l}</li>' for l in links)}</ul>
      {f'<p class="pkg-authors">By {", ".join(self.person_html(a, root) for a in pkg["authors"])}</p>' if pkg.get('authors') else ''}
      {f'<p class="pkg-license">License: {esc(pkg["license"])}</p>' if pkg.get('license') else ''}
      {f'<p class="pkg-project">Project: <a href="{root}projects/{proj["slug"]}.html">{proj["title"]}</a></p>' if proj else ''}
      {f'<p class="pkg-papers-title">Papers</p><ul class="pkg-papers">{papers}</ul>' if papers else ''}
    </aside>
  </div>
</article>"""

    def build_projects(self):
        repo = self.site.get("repository", "").rstrip("/")
        branch = self.site.get("branch", "main")
        for p in self.projects:
            rel = f"projects/{p['slug']}.html"
            root = "../"
            numbers = OrderedDict((e.key, i) for i, e in enumerate(p["pubs"], 1))
            extra: list[str] = []
            doc: TexDocument = p["doc"]
            conv = doc.converter(cite=self.cite_resolver(numbers, extra, p["path"].name),
                                 asset=self.asset_resolver(rel),
                                 visual=lambda name, opts: self.visual(name, opts),
                                 warn=self.warn)
            body = conv.convert(doc.body)
            # publication list (numbered) and further references
            items = "".join(self.pub_item(e, root, label=str(numbers[e.key]), id_prefix="ref-",
                                          exclude_project=p["key"]) for e in p["pubs"])
            pub_section = (f'<section class="project-pubs" id="publications" aria-labelledby="h-pubs">'
                           f'<div class="section-head"><h2 id="h-pubs">Publications</h2>'
                           f'<a class="more" href="{root}bib/project-{attr(p["key"])}.bib" download>'
                           f'BibTeX of all {len(p["pubs"])}</a></div>'
                           f'<ol class="pubs numbered">{items}</ol></section>') if p["pubs"] else ""
            ext = [k for k in extra if k not in {e.key for e in p["pubs"]}]
            if ext:
                ext_items = "".join(self.pub_item(self.bib[k], root, label=str(numbers[k]), id_prefix="ref-",
                                                  exclude_project=p["key"]) for k in ext)
                pub_section += (f'<section class="project-refs" aria-labelledby="h-refs"><h2 id="h-refs">Other references</h2>'
                                f'<ol class="pubs numbered">{ext_items}</ol></section>')
            if "\x00PUBLICATIONS\x00" in body:
                body = body.replace("\x00PUBLICATIONS\x00", pub_section, 1).replace("\x00PUBLICATIONS\x00", "")
                trailer = ""
            else:
                trailer = pub_section
            body = body.replace("\x00TOC\x00", conv.toc_html())

            def sw(m):
                key = m.group(1)
                pkg = next((s for s in self.software if s.get("key") == key), None)
                if not pkg:
                    self.warn(f"{p['path'].name}: unknown software '{key}'")
                    return ""
                return self.software_card(pkg, root)
            body = re.sub(r"\x00SOFTWARE:([^\x00]*)\x00", sw, body)
            # wrap the prose part (everything before the publication list) for typography
            if pub_section and pub_section in body:
                before, after = body.split(pub_section, 1)
                body = f'<div class="prose">{before}{conv.footnotes_html()}</div>{pub_section}<div class="prose">{after}</div>'
            else:
                body = f'<div class="prose">{body}{conv.footnotes_html()}</div>{trailer}'
            n, span = self.project_meta(p)
            collab = ", ".join(self.person_html(c, root) for c in p["collaborators"])
            source_note = "Built from LaTeX, BibTeX and TOML sources."
            if repo:
                src_url = f"{repo}/blob/{branch}/content/projects/{p['path'].name}"
                source_note = f'This page is generated from <a href="{attr(src_url)}">{esc(p["path"].name)}</a>.'
            head = f"""
<header class="page-head project-head">
  <p class="crumb"><a href="{root}research.html">Research</a></p>
  <h1>{p['title']}</h1>
  <p class="lede">{p['summary']}</p>
  <dl class="facts">
    <div><dt>Publications</dt><dd><a href="#publications">{n}</a>, {span}</dd></div>
    {f'<div><dt>Collaborators</dt><dd>{collab}</dd></div>' if collab else ''}
  </dl>
</header>"""
            content = f'<article class="project">{head}{body}</article>'
            self.write_page(rel, plain_text(p["title"]), content, active="research.html",
                            description=plain_text(p["summary"]), macros=mathjax_macros(conv),
                            body_class="project-page", source_note=source_note)
            # BibTeX for the project
            bib = "\n\n".join(e.to_bibtex() for e in p["pubs"]) + "\n"
            (self.out / "bib").mkdir(parents=True, exist_ok=True)
            (self.out / "bib" / f"project-{p['key']}.bib").write_text(bib, encoding="utf-8")

    def build_tex_pages(self):
        for path in sorted((CONTENT / "pages").glob("*.tex")):
            if path.name.startswith("_"):
                continue
            rel = f"{path.stem}.html"
            doc = TexDocument(str(path), shared_preamble=self.shared_preamble)
            numbers: OrderedDict = OrderedDict()
            extra: list[str] = []
            conv = doc.converter(cite=self.cite_resolver(numbers, extra, path.name),
                                 asset=self.asset_resolver(rel),
                                 visual=lambda name, opts: self.visual(name, opts), warn=self.warn)
            body = conv.convert(doc.body).replace("\x00PUBLICATIONS\x00", "").replace("\x00TOC\x00", conv.toc_html())
            body = re.sub(r"\x00SOFTWARE:([^\x00]*)\x00", "", body)
            refs = ""
            if extra:
                refs = ('<section class="project-refs"><h2>References</h2><ol class="pubs numbered">'
                        + "".join(self.pub_item(self.bib[k], "", label=str(numbers[k]), id_prefix="ref-") for k in extra)
                        + "</ol></section>")
            title_src = doc.meta.get("title") or doc.meta.get("title_tex") or path.stem
            title = self.tex(title_src)
            content = (f'<article class="tex-page"><header class="page-head"><h1>{title}</h1></header>'
                       f'<div class="prose">{body}{conv.footnotes_html()}</div>{refs}</article>')
            nav_hrefs = {n["href"] for n in self.config.get("nav", [])}
            self.write_page(rel, plain_text(title), content, active=rel if rel in nav_hrefs else "",
                            description=plain_text(self.tex(doc.meta.get("summary", ""))),
                            macros=mathjax_macros(conv))

    def build_publications(self):
        root = ""
        kinds = Counter(e.kind for e in self.pubs)
        years = Counter(e.year for e in self.pubs)
        kind_buttons = ['<button type="button" class="chip" data-filter="kind" data-value="" aria-pressed="true">All</button>']
        for k, label in KIND_LABEL.items():
            if kinds.get(k):
                kind_buttons.append(f'<button type="button" class="chip" data-filter="kind" data-value="{k}" '
                                    f'aria-pressed="false">{label} <span class="count">{kinds[k]}</span></button>')
        proj_buttons = ['<button type="button" class="chip" data-filter="project" data-value="" aria-pressed="true">All projects</button>']
        for p in self.projects:
            proj_buttons.append(f'<button type="button" class="chip" data-filter="project" data-value="{attr(p["key"])}" '
                                f'aria-pressed="false">{p["title"]}</button>')
        controls = f"""
<div class="pub-controls">
  <label class="search"><span class="visually-hidden">Search publications</span>
    <input type="search" id="pub-search" placeholder="Search titles, authors, venues" autocomplete="off"></label>
  <div class="chips" role="group" aria-label="Filter by type">{''.join(kind_buttons)}</div>
  <div class="chips" role="group" aria-label="Filter by project">{''.join(proj_buttons)}</div>
  <p class="pub-count" aria-live="polite"><span id="pub-shown">{len(self.pubs)}</span> of {len(self.pubs)} shown
  <button type="button" class="linklike" id="pub-reset" hidden>Clear filters</button></p>
</div>"""
        groups = []
        for y in sorted(years, reverse=True):
            items = "".join(self.pub_item(e, root) for e in self.pubs if e.year == y)
            groups.append(f'<section class="pub-year" data-year="{y}"><h2>{y}</h2><ol class="pubs">{items}</ol></section>')
        head = f"""
<header class="page-head">
  <h1>Publications</h1>
  <p class="lede">{len(self.pubs)} journal articles, conference papers, preprints and theses.
  Every entry has its BibTeX one click away.</p>
  <p class="page-actions"><a class="cta" href="bib/publications.bib" download="caoslab-publications.bib">Download all as BibTeX</a>
  <a href="https://scholar.google.com/citations?user=KbYb4g8AAAAJ&amp;hl=en">Google Scholar profile</a></p>
</header>"""
        empty = '<p class="pub-empty" hidden>No publication matches these filters. <button type="button" class="linklike" id="pub-reset-2">Clear filters</button></p>'
        self.write_page("publications.html", "Publications", head + controls + empty + "".join(groups),
                        active="publications.html", body_class="pubs-page",
                        description=f"All {len(self.pubs)} publications with downloadable BibTeX.")
        # BibTeX files
        bibdir = self.out / "bib"
        bibdir.mkdir(parents=True, exist_ok=True)
        for e in list(self.pubs) + list(self.refs):
            (bibdir / f"{e.key}.bib").write_text(e.to_bibtex() + "\n", encoding="utf-8")
        allbib = (f"% {self.site.get('title', '')} -- publications\n% Generated {self.built}\n\n"
                  + "\n\n".join(e.to_bibtex() for e in self.pubs) + "\n")
        (bibdir / "publications.bib").write_text(allbib, encoding="utf-8")

    def build_software(self):
        root = ""
        cards = "".join(self.software_card(pkg, root, heading="h2") for pkg in self.software)
        head = """
<header class="page-head">
  <h1>Software</h1>
  <p class="lede">Open-source implementations of our methods.</p>
</header>"""
        self.write_page("software.html", "Software", head + cards, active="software.html",
                        description="Open-source software from the lab.")

    def build_people(self):
        root = ""
        pi = self.pi
        career = "".join(f'<li><span class="c-what">{esc(c["what"])}</span><span class="c-where">{esc(c["where"])}</span></li>'
                         for c in pi.get("career", []))
        interests = "".join(f"<li>{esc(i)}</li>" for i in pi.get("interests", []))
        links = "".join(f'<li><a href="{attr(l["href"])}">{esc(l["label"])}</a></li>' for l in pi.get("links", []))
        pi_html = f"""
<section class="pi-full" aria-labelledby="h-pi">
  <div class="pi-photo">{self.photo_or_monogram(pi.get('name', ''), pi.get('photo', ''), root, 'large')}</div>
  <div class="pi-text">
    <h2 id="h-pi">{esc(pi.get('name', ''))}</h2>
    <p class="pi-position">{esc(pi.get('position', ''))}, principal investigator</p>
    <p>{self.tex(pi.get('bio', '').strip())}</p>
    <ul class="link-list"><li class="pi-email">{esc(pi.get('email', ''))}</li>{links}</ul>
    <div class="pi-cols">
      <div><h3>Positions and degrees</h3><ul class="career">{career}</ul></div>
      <div><h3>Research interests</h3><ul class="interests">{interests}</ul></div>
    </div>
  </div>
</section>"""
        cards = []
        for m in self.people.get("member", []):
            co = ""
            if m.get("cosupervisor"):
                name = esc(m["cosupervisor"])
                if m.get("cosupervisor_url"):
                    name = f'<a href="{attr(m["cosupervisor_url"])}">{name}</a>'
                co = f'<p class="m-co">With {name}</p>'
            unit = f", {esc(m['unit'])}" if m.get("unit") else ""
            since = f'<p class="m-since">Since {esc(m["since"])}</p>' if m.get("since") else ""
            nm = esc(m["name"])
            if m.get("url"):
                nm = f'<a href="{attr(m["url"])}">{nm}</a>'
            topic = f'<p class="m-topic">{self.tex(m["topic"])}</p>' if m.get("topic") else ""
            bio = f'<p class="m-bio">{self.tex(m["bio"].strip())}</p>' if m.get("bio") else ""
            email = f'<p class="m-email">{esc(m["email"])}</p>' if m.get("email") else ""
            cards.append(f"""
<li class="member" id="{self.person_anchor(m['name'])}">
  {self.photo_or_monogram(m['name'], m.get('photo', ''), root)}
  <div><h3>{nm}</h3><p class="m-role">{esc(m.get('role', ''))}{unit}</p>
  {topic}{bio}{co}{since}{email}</div>
</li>""")
        alumni_items = []
        for a in self.people.get("alumnus", []):
            now = f'<span class="a-now">Currently {esc(a["now"])}</span>' if a.get("now") else ""
            videos = "".join(f'<a href="{attr(v["href"])}">{esc(v.get("label", "Video"))}</a>' for v in a.get("videos", []))
            videos = f'<span class="a-videos">{videos}</span>' if videos else ""
            anchor = self.person_anchor(a["name"])
            if any(self.person_anchor(m["name"]) == anchor for m in self.people.get("member", [])):
                anchor += "-project"        # also a current member, whose entry keeps the plain anchor
            alumni_items.append(
                f'<li id="{anchor}"><span class="a-name">{esc(a["name"])}</span> '
                f'<span class="a-degree">{esc(a.get("degree", ""))}</span>'
                f'<span class="a-thesis">{self.tex(a.get("thesis", ""))}</span>{videos}{now}</li>')
        alumni = "".join(alumni_items)
        def award_name(a):
            what = esc(a["what"])                    # with `url`, the name links to the official announcement
            return f'<a href="{attr(a["url"])}">{what}</a>' if a.get("url") else what
        awards = "".join(f'<li><span class="aw-year">{esc(a["year"])}</span> {self.person_html(a["who"], root)}, {award_name(a)}</li>'
                         for a in self.people.get("award", []))
        def last_name(c):
            return name_key(c["name"].split()[-1])
        collaborators = "".join(f'<li><a href="{attr(c["url"])}">{esc(c["name"])}</a></li>'
                                for c in sorted(self.coauthors, key=last_name) if c.get("url"))
        collab_html = (f'<section aria-labelledby="h-collab"><h2 id="h-collab">Collaborators</h2>'
                       f'<p class="section-note">Co-authors and co-supervisors outside the lab, linked to their websites.</p>'
                       f'<ul class="collaborators">{collaborators}</ul></section>') if collaborators else ""
        photos = {}
        for ph in self.people.get("lab_photo", []):      # grouped by caption, in the order of the file
            photos.setdefault(ph.get("caption", ""), []).append(ph)
        life = "".join(
            '<figure class="lab-photos"><div>' + "".join(
                f'<a href="{root}{attr(ph["src"])}"><img src="{root}{attr(ph["src"])}" alt="{attr(ph["alt"])}" '
                f'width="{int(ph["width"])}" height="{int(ph["height"])}" loading="lazy"></a>' for ph in group)
            + f'</div><figcaption>{esc(caption)}</figcaption></figure>' for caption, group in photos.items())
        life_html = (f'<section aria-labelledby="h-life"><h2 id="h-life">Lab life</h2>{life}</section>' if life else "")
        content = f"""
<header class="page-head"><h1>People</h1></header>
{pi_html}
<section aria-labelledby="h-members"><h2 id="h-members">Members</h2><ul class="members">{''.join(cards)}</ul></section>
<div class="people-cols">
  <section aria-labelledby="h-alumni"><h2 id="h-alumni">Alumni</h2><ul class="alumni">{alumni}</ul></section>
  <section aria-labelledby="h-awards"><h2 id="h-awards">Student awards</h2><ul class="awards">{awards}</ul></section>
</div>
{life_html}
{collab_html}"""
        self.write_page("people.html", "People", content, active="people.html",
                        description="The principal investigator, members and alumni of the lab.")

    def build_teaching(self):
        counts = self.demo_counts()
        film_counts = self.film_counts()
        lect = []
        for y in self.teaching.get("lecturer", []):
            courses = []
            for c in y.get("courses", []):
                title = esc(c["title"])
                if c.get("url"):
                    title = f'<a href="{attr(c["url"])}">{title}</a>'
                num = f'<span class="c-num">{esc(c["number"])}</span> ' if c.get("number") else ""
                n_demos = counts.get(c.get("number", ""), 0) if c.get("number") else 0
                demos = (f' <a class="t-demos" href="demos/index.html#c-{attr(c["number"])}">'
                         f'{n_demos} interactive demo{"s" if n_demos != 1 else ""}</a>' if n_demos else "")
                n_films = film_counts.get(c.get("number", ""), 0) if c.get("number") else 0
                films = (f' <a class="t-demos" href="films/index.html#c-{attr(c["number"])}">'
                         f'{n_films} lecture film{"s" if n_films != 1 else ""}</a>' if n_films else "")
                courses.append(f'<li>{num}{title} <span class="term">{esc(c.get("term", ""))}</span>{demos}{films}</li>')
            lect.append(f'<li class="t-year"><span class="t-y">{esc(y["year"])}</span><ul>{"".join(courses)}</ul></li>')
        ta_items = []
        for a in self.teaching.get("assistant", []):
            courses = "".join(f"<li>{esc(c)}</li>" for c in a.get("courses", []))
            ta_items.append(f'<li class="t-year"><span class="t-y">{esc(a.get("years", ""))}</span><div>'
                            f'<p class="t-where">{esc(a["where"])}</p><ul>{courses}</ul></div></li>')
        ta = "".join(ta_items)
        inst = esc(self.aff.get("institution", ""))
        content = f"""
<header class="page-head"><h1>Teaching</h1></header>
{self.teaching_subnav("", "courses")}
<div class="teaching-cols">
<section aria-labelledby="h-lect"><h2 id="h-lect">Lecturer, {inst}</h2><ul class="t-list">{''.join(lect)}</ul></section>
<section aria-labelledby="h-ta"><h2 id="h-ta">Teaching assistant</h2><ul class="t-list">{ta}</ul></section>
</div>"""
        self.write_page("teaching.html", "Teaching", content, active="teaching.html",
                        description="Courses taught by the lab.")

    # ------------------------------------------------------------------ demos
    def course_titles(self) -> dict:
        """Course number -> title, from teaching.toml (newest entry wins)."""
        titles = {}
        for y in self.teaching.get("lecturer", []):
            for c in y.get("courses", []):
                if c.get("number"):
                    titles.setdefault(c["number"], c["title"])
        return titles

    def demo_ok(self, d: dict) -> bool:
        if not d.get("slug") or not d.get("title"):
            self.warn("demos.toml: every demo needs a slug and a title")
            return False
        if not (STATIC / "demos" / f"{d['slug']}.html").exists():
            self.warn(f"demos.toml: static/demos/{d['slug']}.html not found")
            return False
        return True

    def valid_demos(self) -> list:
        return [d for d in self.demos if self.demo_ok(d)]

    def demo_counts(self) -> dict:
        counts: dict[str, int] = {}
        for d in self.valid_demos():
            counts[d.get("course", "")] = counts.get(d.get("course", ""), 0) + 1
        return counts

    def teaching_subnav(self, root: str, current: str) -> str:
        """Sub-menu shared by the Teaching page, the demos page and the films page (only when there are demos or films)."""
        links = [("courses", f"{root}teaching.html", "Courses")]
        if self.valid_demos():
            links.append(("demos", f"{root}demos/index.html", "Interactive demos"))
        if self.valid_films():
            links.append(("films", f"{root}films/index.html", "Lecture films"))
        if len(links) == 1:
            return ""
        cur = ' aria-current="page"'
        items = "".join(f'<li><a href="{href}"{cur if key == current else ""}>{label}</a></li>'
                        for key, href, label in links)
        return f'<nav class="subnav" aria-label="Teaching"><ul>{items}</ul></nav>'

    def demos_list_html(self, root: str) -> str:
        """The demos grouped by course, for the demos page."""
        titles = self.course_titles()
        groups: dict[str, list] = {}
        for d in self.valid_demos():
            groups.setdefault(d.get("course", ""), []).append(d)
        blocks = []
        for num, ds in groups.items():
            if num and num not in titles:
                self.warn(f"demos.toml: course {num} is not in teaching.toml")
            cid = f"c-{num or 'other'}"
            head = (f'<span class="c-num">{esc(num)}</span> ' if num else "") + esc(titles.get(num, "Other demos"))
            items = []
            for d in ds:
                ref = f' <span class="demo-ref">{esc(d["ref"])}</span>' if d.get("ref") else ""
                blurb = f'<p class="demo-blurb">{esc(d["blurb"])}</p>' if d.get("blurb") else ""
                items.append(f'<li><a class="demo-link" href="{root}demos/{attr(d["slug"])}.html">'
                             f'{esc(d["title"])}</a>{ref}{blurb}</li>')
            blocks.append(f'<section aria-labelledby="{cid}"><h2 id="{cid}">{head}</h2>'
                          f'<ul class="demo-list">{"".join(items)}</ul></section>')
        return f'<div class="demo-courses">{"".join(blocks)}</div>'

    def build_demos(self):
        demos = self.valid_demos()
        if not demos:
            return
        # the list of all demos, a sub-page of Teaching
        content = f"""
<header class="page-head"><h1>Interactive demos</h1>
<p class="lede">Demos from the courses that run in the browser. Each opens on its own page; the
references point to the lecture notes.</p></header>
{self.teaching_subnav("../", "demos")}
{self.demos_list_html("../")}"""
        self.write_page("demos/index.html", "Interactive demos", content, active="teaching.html",
                        description="Interactive demos from the courses of the lab, running in the browser.")
        # one page per demo
        titles = self.course_titles()
        for d in demos:
            root = "../"
            src = f"{root}static/demos/{attr(d['slug'])}.html"
            num = d.get("course", "")
            course = (f' <span aria-hidden="true">›</span> <a href="index.html#c-{attr(num)}">'
                      f'<span class="c-num">{esc(num)}</span> {esc(titles[num])}</a>' if num in titles else "")
            content = f"""
<header class="demo-head">
  <p class="crumb"><a href="{root}teaching.html">Teaching</a> <span aria-hidden="true">›</span> <a href="index.html">Interactive demos</a>{course}</p>
  <h1 class="visually-hidden">{esc(d['title'])}</h1>
  <a class="demo-full" href="{src}">Open full screen</a>
</header>
<iframe class="demo-frame" src="{src}" title="{attr(d['title'])} (interactive demo)"></iframe>"""
            self.write_page(f"demos/{d['slug']}.html", d["title"], content, active="teaching.html",
                            description=d.get("blurb", ""), body_class="demo-page")

    # ------------------------------------------------------------------ lecture films
    def film_ok(self, f: dict) -> bool:
        if not f.get("slug") or not f.get("title"):
            self.warn("films.toml: every film needs a slug and a title")
            return False
        if not (STATIC / "films" / f"{f['slug']}.html").exists():
            self.warn(f"films.toml: static/films/{f['slug']}.html not found")
            return False
        return True

    def valid_films(self) -> list:
        return [f for f in self.films if self.film_ok(f)]

    def film_counts(self) -> dict:
        counts: dict[str, int] = {}
        for f in self.valid_films():
            counts[f.get("course", "")] = counts.get(f.get("course", ""), 0) + 1
        return counts

    def films_list_html(self, root: str) -> str:
        """The films grouped by course, for the films page."""
        titles = self.course_titles()
        groups: dict[str, list] = {}
        for f in self.valid_films():
            groups.setdefault(f.get("course", ""), []).append(f)
        blocks = []
        for num, fs in groups.items():
            if num and num not in titles:
                self.warn(f"films.toml: course {num} is not in teaching.toml")
            cid = f"c-{num or 'other'}"
            head = (f'<span class="c-num">{esc(num)}</span> ' if num else "") + esc(titles.get(num, "Other films"))
            items = []
            for f in fs:
                length = (f' <span class="demo-ref"><span class="visually-hidden">length </span>{esc(f["length"])}</span>'
                          if f.get("length") else "")
                blurb = f'<p class="demo-blurb">{esc(f["blurb"])}</p>' if f.get("blurb") else ""
                items.append(f'<li><a class="demo-link" href="{root}films/{attr(f["slug"])}.html">'
                             f'{esc(f["title"])}</a>{length}{blurb}</li>')
            blocks.append(f'<section aria-labelledby="{cid}"><h2 id="{cid}">{head}</h2>'
                          f'<ul class="demo-list">{"".join(items)}</ul></section>')
        return f'<div class="demo-courses">{"".join(blocks)}</div>'

    FILM_KEYS = ('<kbd>Space</kbd> play or pause · <kbd>←</kbd> <kbd>→</kbd> 5 seconds back or forward · '
                 '<kbd>Page Up</kbd> <kbd>Page Down</kbd> previous or next scene · '
                 '<kbd>L</kbd> lecture mode, which stops at the end of each scene · '
                 '<kbd>M</kbd> sound on or off · <kbd>F</kbd> full screen')

    def build_films(self):
        films = self.valid_films()
        if not films:
            return
        # the list of all films, a sub-page of Teaching
        content = f"""
<header class="page-head"><h1>Lecture films</h1>
<p class="lede">Short animated films that sum up the lectures, three and a half to five minutes
each, with music. Each opens on its own page and plays in the browser.</p></header>
{self.teaching_subnav("../", "films")}
{self.films_list_html("../")}"""
        self.write_page("films/index.html", "Lecture films", content, active="teaching.html",
                        description="Short animated films that sum up the lectures of the lab's courses, playing in the browser.")
        # one page per film, with the previous and next film of its course
        titles = self.course_titles()
        for f in films:
            root = "../"
            src = f"{root}static/films/{attr(f['slug'])}.html"
            num = f.get("course", "")
            course = (f' <span aria-hidden="true">›</span> <a href="index.html#c-{attr(num)}">'
                      f'<span class="c-num">{esc(num)}</span> {esc(titles[num])}</a>' if num in titles else "")
            same = [g for g in films if g.get("course", "") == num]
            i = same.index(f)
            prev = (f'<a class="film-prev" rel="prev" href="{attr(same[i - 1]["slug"])}.html">'
                    f'<span aria-hidden="true">← </span>{esc(same[i - 1]["title"])}</a>' if i > 0 else "<span></span>")
            nxt = (f'<a class="film-next" rel="next" href="{attr(same[i + 1]["slug"])}.html">'
                   f'{esc(same[i + 1]["title"])}<span aria-hidden="true"> →</span></a>' if i + 1 < len(same) else "")
            content = f"""
<header class="demo-head">
  <p class="crumb"><a href="{root}teaching.html">Teaching</a> <span aria-hidden="true">›</span> <a href="index.html">Lecture films</a>{course}</p>
  <h1 class="visually-hidden">{esc(f['title'])}</h1>
  <a class="demo-full" href="{src}">Open full screen</a>
</header>
<iframe class="film-frame" src="{src}" title="{attr(f['title'])} (lecture film)" allowfullscreen></iframe>
<p class="film-keys">{self.FILM_KEYS}</p>
<nav class="film-nav" aria-label="Previous and next film">{prev}{nxt}</nav>"""
            page_title = f"{titles[num]}, {f['title']}" if num in titles else f["title"]
            self.write_page(f"films/{f['slug']}.html", page_title, content, active="teaching.html",
                            description=re.sub(r"\\\((.+?)\\\)", r"\1", f.get("blurb", "")), body_class="film-page")

    def build_404(self):
        content = """
<header class="page-head"><h1>Page not found</h1>
<p class="lede">This address does not exist (any more). The menu above leads to every page;
the <a href="publications.html">publication list</a> has all papers.</p></header>"""
        self.write_page("404.html", "Page not found", content)

    # ------------------------------------------------------------------ assets
    def copy_static(self):
        dest = self.out / "static"
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(STATIC, dest)
        # Demos and films opened on their own ("Open full screen") count their visits too; the
        # sources in static/ stay as they are, only the built copies get the counting script.
        attrs = self.stats_attrs()
        if attrs:
            tag = f'<script defer src="../js/stats.js" {attrs}></script>\n'.encode("utf-8")
            for sub in ("demos", "films"):
                for f in sorted((dest / sub).glob("*.html")):
                    data = f.read_bytes()
                    i = data.lower().find(b"</head>")
                    if i < 0:
                        self.warn(f"static/{sub}/{f.name}: no </head>, so visits to it on its own are not counted")
                        continue
                    f.write_bytes(data[:i] + tag + data[i:])

    # ------------------------------------------------------------------ visit counts
    def stats_attrs(self) -> str:
        """The data-* attributes of static/js/stats.js ("" = count nothing), from [analytics] in config.toml."""
        if hasattr(self, "_stats_attrs"):
            return self._stats_attrs
        self._stats_attrs = ""
        gc = str(self.config.get("analytics", {}).get("goatcounter", "")).strip().rstrip("/")
        if not gc:
            return ""
        if re.fullmatch(r"[a-z0-9-]+", gc):          # just the code, e.g. "caoslab"
            gc = f"https://{gc}.goatcounter.com"
        if not re.fullmatch(r"https://[a-z0-9.-]+\.[a-z]{2,}", gc):
            self.warn("config.toml: [analytics] goatcounter should be the dashboard's address, "
                      f"e.g. https://caoslab.goatcounter.com, not {gc!r}; visits are not counted")
            return ""
        host = (self.site.get("cname", "").strip()
                or urllib.parse.urlsplit(self.site.get("url", "")).hostname or "")
        if not host:
            self.warn("config.toml: counting visits needs the site's public address (url or cname)")
            return ""
        self._stats_attrs = f'data-endpoint="{attr(gc)}/count" data-host="{attr(host)}"'
        return self._stats_attrs

    def write_meta(self):
        base = self.site.get("url", "").rstrip("/")
        if base:
            urls = "".join(f"<url><loc>{esc(base + '/' + (p if p != 'index.html' else ''))}</loc></url>\n"
                           for p in self.pages if p != "404.html")
            (self.out / "sitemap.xml").write_text(
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + "</urlset>\n",
                encoding="utf-8")
            (self.out / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n",
                                                 encoding="utf-8")
        (self.out / ".nojekyll").write_text("", encoding="utf-8")
        if self.site.get("cname"):
            (self.out / "CNAME").write_text(self.site["cname"].strip() + "\n", encoding="utf-8")

    # ------------------------------------------------------------------ main
    def build(self):
        if self.out.exists():
            for child in self.out.iterdir():
                if child.is_dir():
                    shutil.rmtree(child)
                else:
                    child.unlink()
        self.out.mkdir(parents=True, exist_ok=True)
        self.load()
        self.copy_static()
        self.build_home()
        self.build_research()
        self.build_projects()
        self.build_publications()
        self.build_software()
        self.build_people()
        self.build_teaching()
        self.build_demos()
        self.build_films()
        self.build_tex_pages()
        self.build_404()
        self.write_meta()


def source_files():
    for base in (CONTENT, STATIC, TEMPLATES, ROOT / "lib"):
        for p in base.rglob("*"):
            if p.is_file():
                yield p
    yield ROOT / "config.toml"


def snapshot():
    return {str(p): p.stat().st_mtime for p in source_files()}


def run_build(out: Path) -> Site:
    t0 = time.time()
    site = Site(out)
    site.build()
    dt_ms = (time.time() - t0) * 1000
    print(f"Built {len(site.pages)} pages into {out} in {dt_ms:.0f} ms.")
    for w in site.warnings:
        print("  warning:", w)
    return site


def serve(out: Path, port: int):
    import functools
    import http.server

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    print(f"Serving at http://localhost:{port}/  (Ctrl+C to stop; rebuilding on changes)")
    state = snapshot()
    try:
        while True:
            time.sleep(1)
            now = snapshot()
            if now != state:
                state = now
                try:
                    run_build(out)
                except Exception as exc:  # keep serving
                    print("Build failed:", exc)
    except KeyboardInterrupt:
        httpd.shutdown()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(ROOT / "_site"), help="output folder (default: _site)")
    ap.add_argument("--serve", action="store_true", help="serve the site locally and rebuild on changes")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--strict", action="store_true", help="fail if there are warnings")
    ap.add_argument("--mathjax", help="override the MathJax URL (e.g. a local copy for offline previews)")
    args = ap.parse_args()
    out = Path(args.out).resolve()
    if args.mathjax:
        os.environ["SITE_MATHJAX"] = args.mathjax
    site = run_build(out)
    if args.strict and site.warnings:
        sys.exit(1)
    if args.serve:
        serve(out, args.port)


if __name__ == "__main__":
    main()
