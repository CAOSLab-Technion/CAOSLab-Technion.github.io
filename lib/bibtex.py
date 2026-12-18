"""
A small, dependency-free BibTeX reader/writer for the website.

* parse_bibtex(text) -> list[Entry]
* Entry.to_bibtex(clean=True) -> str   (standard fields only, ready to download)
* split_names(), format_name()          (author lists)
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

MONTHS = {
    "jan": "1", "feb": "2", "mar": "3", "apr": "4", "may": "5", "jun": "6",
    "jul": "7", "aug": "8", "sep": "9", "oct": "10", "nov": "11", "dec": "12",
}
MONTH_NAMES = ["", "Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.",
               "Sep.", "Oct.", "Nov.", "Dec."]

# Fields that only steer the website; they are left out of downloaded BibTeX.
WEB_FIELDS = {
    "project", "projects", "pdf", "code", "slides", "video", "poster", "talk",
    "website", "selected", "status", "award", "abstract", "arxiv", "abbr",
    "thumbnail", "preview", "tags", "web", "note_web", "venue_short", "html",
    "supplement", "data", "blog", "hidden",
}

FIELD_ORDER = [
    "author", "editor", "title", "journal", "booktitle", "series", "volume",
    "number", "pages", "year", "month", "edition", "chapter", "type", "school",
    "institution", "organization", "publisher", "address", "howpublished",
    "eprint", "archiveprefix", "primaryclass", "isbn", "issn", "doi", "url",
    "note",
]
FIELD_CASE = {"archiveprefix": "archivePrefix", "primaryclass": "primaryClass"}


@dataclass
class Entry:
    type: str
    key: str
    fields: dict = field(default_factory=dict)  # lower-case name -> raw LaTeX value
    order: int = 0

    def get(self, name: str, default: str = "") -> str:
        return self.fields.get(name.lower(), default)

    def __contains__(self, name: str) -> bool:
        return name.lower() in self.fields

    @property
    def year(self) -> int:
        m = re.search(r"\d{4}", self.get("year"))
        return int(m.group(0)) if m else 0

    @property
    def month(self) -> int:
        m = self.get("month").strip().lower()
        if m[:3] in MONTHS:
            return int(MONTHS[m[:3]])
        return int(m) if m.isdigit() else 0

    @property
    def projects(self) -> list[str]:
        raw = self.get("project") or self.get("projects")
        return [p.strip() for p in re.split(r"[,;]", raw) if p.strip()]

    @property
    def kind(self) -> str:
        """journal | conference | preprint | thesis | book | other"""
        t = self.type
        if t == "article":
            j = self.get("journal").lower()
            if "arxiv" in j or "preprint" in j:
                return "preprint"
            return "journal"
        if t in ("inproceedings", "conference", "proceedings"):
            return "conference"
        if t in ("phdthesis", "mastersthesis", "thesis"):
            return "thesis"
        if t in ("book", "incollection", "inbook"):
            return "book"
        if t in ("misc", "unpublished", "techreport", "online", "preprint"):
            if self.get("eprint") or "arxiv" in self.get("howpublished").lower() \
                    or "arxiv" in self.get("archiveprefix").lower():
                return "preprint"
            return "preprint" if t in ("unpublished", "preprint") else "other"
        return "other"

    def to_bibtex(self, clean: bool = True) -> str:
        names = [f for f in self.fields if not (clean and f in WEB_FIELDS)]
        ordered = [f for f in FIELD_ORDER if f in names]
        ordered += sorted(f for f in names if f not in FIELD_ORDER)
        width = max((len(FIELD_CASE.get(f, f)) for f in ordered), default=0)
        lines = [f"@{self.type}{{{self.key},"]
        for f in ordered:
            val = self.fields[f]
            name = FIELD_CASE.get(f, f)
            if f == "month" and val.strip().lower()[:3] in MONTHS and not val.strip().isdigit():
                lines.append(f"  {name.ljust(width)} = {val.strip().lower()[:3]},")
            else:
                lines.append(f"  {name.ljust(width)} = {{{val}}},")
        if len(lines) > 1:
            lines[-1] = lines[-1].rstrip(",")
        lines.append("}")
        return "\n".join(lines)


# ---------------------------------------------------------------------------
# parser
# ---------------------------------------------------------------------------

class BibError(ValueError):
    pass


def _match(s: str, i: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            i += 2
            continue
        if c == open_ch:
            depth += 1
        elif c == close_ch:
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise BibError("unbalanced braces")


def parse_bibtex(text: str, strings: dict | None = None, warn=None) -> list[Entry]:
    strings = dict(strings or {})
    entries: list[Entry] = []
    i, n = 0, len(text)
    order = 0
    while True:
        at = text.find("@", i)
        if at < 0:
            break
        m = re.match(r"@\s*([A-Za-z]+)\s*([{(])", text[at:])
        if not m:
            i = at + 1
            continue
        etype = m.group(1).lower()
        open_ch = m.group(2)
        close_ch = "}" if open_ch == "{" else ")"
        start = at + m.end() - 1
        try:
            end = _match(text, start, open_ch, close_ch)
        except BibError:
            if warn:
                warn(f"unbalanced entry near offset {at}")
            break
        body = text[start + 1:end]
        i = end + 1
        if etype == "comment" or etype == "preamble":
            continue
        if etype == "string":
            mm = re.match(r"\s*([A-Za-z][\w-]*)\s*=\s*", body)
            if mm:
                strings[mm.group(1).lower()] = _parse_value(body, mm.end(), strings)[0]
            continue
        km = re.match(r"\s*([^,\s]+)\s*,", body)
        if not km:
            if warn:
                warn(f"entry without key near offset {at}")
            continue
        key = km.group(1)
        fields = {}
        pos = km.end()
        blen = len(body)
        while pos < blen:
            fm = re.match(r"[\s,]*([A-Za-z][\w:.+-]*)\s*=\s*", body[pos:])
            if not fm:
                break
            fname = fm.group(1).lower()
            pos += fm.end()
            val, pos = _parse_value(body, pos, strings)
            fields[fname] = re.sub(r"\s+", " ", val).strip()
        entries.append(Entry(etype, key, fields, order))
        order += 1
    return entries


def _parse_value(body: str, pos: int, strings: dict) -> tuple[str, int]:
    parts = []
    n = len(body)
    while pos < n:
        while pos < n and body[pos] in " \t\n\r":
            pos += 1
        if pos >= n:
            break
        c = body[pos]
        if c == "{":
            end = _match(body, pos, "{", "}")
            parts.append(body[pos + 1:end])
            pos = end + 1
        elif c == '"':
            j = pos + 1
            depth = 0
            while j < n:
                if body[j] == "\\":
                    j += 2
                    continue
                if body[j] == "{":
                    depth += 1
                elif body[j] == "}":
                    depth -= 1
                elif body[j] == '"' and depth == 0:
                    break
                j += 1
            parts.append(body[pos + 1:j])
            pos = j + 1
        else:
            m = re.match(r"[\w:.+-]+", body[pos:])
            if not m:
                break
            tok = m.group(0)
            low = tok.lower()
            if tok.isdigit():
                parts.append(tok)
            elif low in strings:
                parts.append(strings[low])
            elif low[:3] in MONTHS and len(low) <= 9:
                parts.append(tok)
            else:
                parts.append(tok)
            pos += len(tok)
        while pos < n and body[pos] in " \t\n\r":
            pos += 1
        if pos < n and body[pos] == "#":
            pos += 1
            continue
        break
    while pos < n and body[pos] not in ",":
        pos += 1
    return "".join(parts), pos + 1


# ---------------------------------------------------------------------------
# names
# ---------------------------------------------------------------------------

def _split_top(s: str, sep_re: str) -> list[str]:
    parts, depth, last = [], 0, 0
    i = 0
    n = len(s)
    rx = re.compile(sep_re)
    while i < n:
        c = s[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        elif depth == 0:
            m = rx.match(s, i)
            if m and m.end() > i:
                parts.append(s[last:i])
                last = m.end()
                i = m.end()
                continue
        i += 1
    parts.append(s[last:])
    return [p.strip() for p in parts if p.strip()]


def split_names(field_value: str) -> list[str]:
    return _split_top(field_value, r"\s+and\s+")


def parse_name(name: str) -> tuple[str, str, str, str]:
    """Return (first, von, last, jr) in LaTeX source form."""
    parts = _split_top(name, r"\s*,\s*")
    if len(parts) == 1:
        words = _split_top(parts[0], r"\s+")
        if len(words) == 1:
            return "", "", words[0], ""
        # von part: lower-case words before the last
        first, von, last = [], [], []
        k = 0
        while k < len(words) - 1 and not (words[k][:1].islower() and words[k][:1].isalpha()):
            first.append(words[k])
            k += 1
        while k < len(words) - 1 and words[k][:1].islower():
            von.append(words[k])
            k += 1
        last = words[k:]
        return " ".join(first), " ".join(von), " ".join(last), ""
    if len(parts) == 2:
        last_part, first = parts
        jr = ""
    else:
        last_part, jr, first = parts[0], parts[1], ", ".join(parts[2:])
    words = _split_top(last_part, r"\s+")
    von = []
    while len(words) > 1 and words[0][:1].islower():
        von.append(words.pop(0))
    return first, " ".join(von), " ".join(words), jr


def name_key(text: str) -> str:
    """Normalize a (plain-text) name fragment for matching."""
    t = unicodedata.normalize("NFKD", text)
    t = "".join(ch for ch in t if not unicodedata.combining(ch))
    return re.sub(r"[^a-z]", "", t.lower())
