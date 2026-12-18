"""
texhtml -- turn LaTeX sources into HTML for the lab website.

In the spirit of jemdoc: you write plain-text sources, a small Python script
turns them into static pages.  Here the source language is (a sensible subset
of) LaTeX, so a project description can be the very same file you compile
with pdflatex.

What is supported
-----------------
* preamble: \\newcommand, \\renewcommand, \\def, \\DeclareMathOperator,
  \\newtheorem, \\newenvironment, \\input, \\title, \\author
* sectioning (\\section ... \\paragraph), paragraphs, \\\\, footnotes
* \\textbf, \\emph, \\texttt, \\textsc, \\underline, \\href, \\url, accents
* math: $..$, $$..$$, \\(..\\), \\[..\\], equation/align/gather/multline/...
  (typeset in the browser by MathJax, numbering and \\eqref included)
* itemize / enumerate / description, quote, center, abstract
* theorem-like environments, proof
* figure / table with \\includegraphics, \\caption, \\label, \\ref
* tabular (with \\hline, booktabs rules, \\multicolumn)
* verbatim / lstlisting / minted / \\verb
* \\cite, \\citep, \\citet, \\citeauthor, \\citeyear (resolved by the caller)
* website-only commands (define them as no-ops for pdflatex, see macros.tex):
  \\visual{name}, \\publications, \\software{key}, \\lead{text}

Anything unknown degrades gracefully: the command is dropped, its braced
argument is kept, and a warning with the line number is reported.
"""

from __future__ import annotations

import datetime as _dt
import html
import os
import re
import unicodedata

__all__ = [
    "TexDocument",
    "TexConverter",
    "strip_comments",
    "read_metadata",
    "slugify",
    "plain_text",
]


# ---------------------------------------------------------------------------
# small helpers
# ---------------------------------------------------------------------------

def esc(s: str) -> str:
    return html.escape(s, quote=False)


def esc_attr(s: str) -> str:
    return html.escape(s, quote=True)


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text)
    text = text.encode("ascii", "ignore").decode()
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\\[a-zA-Z]+", "", text)
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text or "section"


def plain_text(html_fragment: str) -> str:
    """Strip tags from an HTML fragment (for titles, search indices, ...)."""
    s = re.sub(r"<[^>]+>", "", html_fragment)
    return html.unescape(s)


MATH_ENVS = {
    "equation", "equation*", "align", "align*", "gather", "gather*",
    "multline", "multline*", "eqnarray", "eqnarray*", "alignat", "alignat*",
    "flalign", "flalign*", "displaymath", "math", "dmath", "dmath*",
}
VERB_ENVS = ("verbatim", "verbatim*", "Verbatim", "lstlisting", "minted", "comment")
_VERB_BEGIN = re.compile(r"\\begin\{(verbatim\*?|Verbatim|lstlisting|minted|comment)\}")

ACCENTS = {
    "'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303",
    "=": "\u0304", ".": "\u0307", "u": "\u0306", "v": "\u030c", "H": "\u030b",
    "c": "\u0327", "k": "\u0328", "r": "\u030a", "b": "\u0331", "d": "\u0323",
}

SYMBOLS = {
    "ss": "ß", "ae": "æ", "AE": "Æ", "oe": "œ", "OE": "Œ", "aa": "å", "AA": "Å",
    "o": "ø", "O": "Ø", "l": "ł", "L": "Ł", "i": "ı", "j": "ȷ",
    "ldots": "…", "dots": "…", "textellipsis": "…", "dag": "†", "ddag": "‡",
    "S": "§", "P": "¶", "copyright": "©", "textcopyright": "©",
    "textregistered": "®", "texttrademark": "™", "pounds": "£", "euro": "€",
    "textdegree": "°", "textbackslash": "\\", "textasciitilde": "~",
    "textasciicircum": "^", "textbar": "|", "textless": "&lt;",
    "textgreater": "&gt;", "textendash": "–", "textemdash": "—",
    "textquoteleft": "‘", "textquoteright": "’", "textquotedblleft": "“",
    "textquotedblright": "”", "textbullet": "•", "textperiodcentered": "·",
    "textunderscore": "_", "textdollar": "$", "slash": "/", "quad": "\u2003",
    "qquad": "\u2003\u2003", "enspace": "\u2002", "thinspace": "\u2009",
    "hfill": " ", "space": " ", "nobreakspace": "\u00a0", "textnumero": "№",
    "checkmark": "✓", "textpm": "±", "texttimes": "×", "textminus": "−",
    "LaTeX": '<span class="latex">L<sup>a</sup>T<sub>e</sub>X</span>',
    "TeX": '<span class="latex">T<sub>e</sub>X</span>',
    "BibTeX": '<span class="latex">Bib<span>T<sub>e</sub>X</span></span>',
    "LaTeXe": '<span class="latex">L<sup>a</sup>T<sub>e</sub>X&#8239;2<sub>ε</sub></span>',
}

ESCAPED_CHARS = {
    "%": "%", "&": "&amp;", "$": "$", "#": "#", "_": "_", "{": "{", "}": "}",
    " ": " ", ",": "\u202f", ";": "\u2005", ":": "\u2005", ">": "\u2005",
    "!": "", "/": "", "-": "&shy;", "@": "", "|": "‖",
}

INLINE_WRAP = {
    "textbf": ("<strong>", "</strong>"),
    "textit": ("<em>", "</em>"),
    "textsl": ("<em>", "</em>"),
    "emph": ("<em>", "</em>"),
    "texttt": ("<code>", "</code>"),
    "textsc": ('<span class="sc">', "</span>"),
    "textsf": ('<span class="sf">', "</span>"),
    "textrm": ('<span class="rm">', "</span>"),
    "textup": ("", ""), "textmd": ("", ""), "textnormal": ("", ""),
    "mbox": ("", ""), "hbox": ("", ""), "text": ("", ""), "makebox": ("", ""),
    "underline": ('<span class="ul">', "</span>"),
    "uline": ('<span class="ul">', "</span>"),
    "sout": ("<s>", "</s>"),
    "textsuperscript": ("<sup>", "</sup>"),
    "textsubscript": ("<sub>", "</sub>"),
    "enquote": ("“", "”"),
    "lead": ('<span class="lead">', "</span>"),
    "highlight": ("<mark>", "</mark>"),
}

# switches that act on the rest of the current group
SWITCHES = {
    "bf": ("<strong>", "</strong>"), "bfseries": ("<strong>", "</strong>"),
    "it": ("<em>", "</em>"), "itshape": ("<em>", "</em>"), "em": ("<em>", "</em>"),
    "sl": ("<em>", "</em>"), "slshape": ("<em>", "</em>"),
    "tt": ("<code>", "</code>"), "ttfamily": ("<code>", "</code>"),
    "sc": ('<span class="sc">', "</span>"), "scshape": ('<span class="sc">', "</span>"),
    "sf": ('<span class="sf">', "</span>"), "sffamily": ('<span class="sf">', "</span>"),
    "rm": ("", ""), "rmfamily": ("", ""), "upshape": ("", ""), "mdseries": ("", ""),
    "normalfont": ("", ""),
    "tiny": ('<span class="small">', "</span>"),
    "scriptsize": ('<span class="small">', "</span>"),
    "footnotesize": ('<span class="small">', "</span>"),
    "small": ('<span class="small">', "</span>"),
    "normalsize": ("", ""),
    "large": ('<span class="large">', "</span>"),
    "Large": ('<span class="large">', "</span>"),
    "LARGE": ('<span class="large">', "</span>"),
    "huge": ('<span class="large">', "</span>"),
    "Huge": ('<span class="large">', "</span>"),
}

SECTION_LEVELS = {
    "part": 2, "chapter": 2, "section": 2, "subsection": 3, "subsubsection": 4,
}

# commands that are dropped together with their mandatory arguments
DROP_WITH_ARGS = {
    "label": 1, "index": 1, "bibliography": 1, "bibliographystyle": 1,
    "addbibresource": 1, "nocite": 1, "usepackage": 1, "RequirePackage": 1,
    "setlength": 2, "addtolength": 2, "setcounter": 2, "addtocounter": 2,
    "pagestyle": 1, "thispagestyle": 1, "graphicspath": 1, "captionsetup": 1,
    "lstset": 1, "hypersetup": 1, "color": 1, "selectlanguage": 1,
    "vspace": 1, "vspace*": 1, "phantom": 1, "hphantom": 1, "vphantom": 1,
    "documentclass": 1, "pagenumbering": 1, "geometry": 1, "definecolor": 3,
    "newcounter": 1, "numberwithin": 2, "setcitestyle": 1, "theoremstyle": 1,
    "title": 1, "author": 1, "date": 1, "thanks": 1, "keywords": 1,
}

# commands that are silently ignored (no arguments)
IGNORE = {
    "noindent", "indent", "centering", "raggedright", "raggedleft", "clearpage",
    "newpage", "pagebreak", "nopagebreak", "linebreak", "nolinebreak",
    "allowbreak", "protect", "relax", "maketitle", "vfill", "null", "smallskip",
    "medskip", "bigskip", "printbibliography", "frenchspacing",
    "nonfrenchspacing", "sloppy", "fussy", "appendix", "hline", "toprule",
    "midrule", "bottomrule", "FloatBarrier", "onecolumn", "twocolumn",
    "normalcolor", "leavevmode", "strut", "ignorespaces", "unskip",
    "frontmatter", "mainmatter", "backmatter", "qedhere", "selectfont",
}

CITE_COMMANDS = {
    "cite": "cite", "citep": "cite", "parencite": "cite", "autocite": "cite",
    "citealp": "alp", "citet": "textual", "textcite": "textual",
    "citeauthor": "author", "citeyear": "year", "citeyearpar": "yearpar",
    "Cite": "cite", "Citet": "textual", "Citep": "cite", "footcite": "cite",
}

REF_COMMANDS = {
    "ref": "ref", "eqref": "eqref", "autoref": "auto", "cref": "auto",
    "Cref": "Auto", "pageref": "ref", "nameref": "name", "vref": "ref",
}

DEFAULT_THEOREMS = {
    # env: (display name, counter, numbered)
    "theorem": ("Theorem", "theorem", True),
    "lemma": ("Lemma", "theorem", True),
    "proposition": ("Proposition", "theorem", True),
    "corollary": ("Corollary", "theorem", True),
    "conjecture": ("Conjecture", "theorem", True),
    "claim": ("Claim", "theorem", True),
    "definition": ("Definition", "definition", True),
    "assumption": ("Assumption", "assumption", True),
    "problem": ("Problem", "problem", True),
    "example": ("Example", "example", True),
    "exercise": ("Exercise", "example", True),
    "remark": ("Remark", "remark", True),
    "note": ("Note", "remark", False),
    "notation": ("Notation", "remark", False),
    "question": ("Question", "question", True),
    "fact": ("Fact", "theorem", True),
    "observation": ("Observation", "theorem", True),
}

# commands with a website meaning; LaTeX fallbacks defined in macros.tex are ignored
WEB_COMMANDS = {"visual", "publications", "software", "lead"}

KIND_NAMES = {
    "section": "Section", "figure": "Figure", "table": "Table",
    "footnote": "Footnote", "item": "Item",
}


# ---------------------------------------------------------------------------
# scanning helpers working on raw strings
# ---------------------------------------------------------------------------

def match_brace(s: str, i: int) -> int:
    """s[i] == '{': return the index just after the matching '}'."""
    depth = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            i += 2
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return n


def match_bracket(s: str, i: int) -> int:
    """s[i] == '[': return index just after the matching ']' (braces protect)."""
    depth = 0
    n = len(s)
    j = i + 1
    while j < n:
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if c == "{":
            j = match_brace(s, j)
            continue
        if c == "[":
            depth += 1
        elif c == "]":
            if depth == 0:
                return j + 1
            depth -= 1
        j += 1
    return n


def find_env_end(s: str, i: int, name: str) -> tuple[int, int]:
    """Body of environment `name` starts at i; return (body_end, after_end)."""
    if name in VERB_ENVS:
        tok = "\\end{%s}" % name
        j = s.find(tok, i)
        if j < 0:
            return len(s), len(s)
        return j, j + len(tok)
    pat = re.compile(r"\\(begin|end)\s*\{" + re.escape(name) + r"\}")
    depth = 1
    for m in pat.finditer(s, i):
        if m.group(1) == "begin":
            depth += 1
        else:
            depth -= 1
            if depth == 0:
                return m.start(), m.end()
    return len(s), len(s)


def strip_comments(src: str) -> str:
    """Remove LaTeX comments, keeping verbatim material and URLs intact."""
    out: list[str] = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c == "\\":
            m = _VERB_BEGIN.match(src, i)
            if m:
                tok = "\\end{%s}" % m.group(1)
                j = src.find(tok, m.end())
                j = n if j < 0 else j + len(tok)
                out.append(src[i:j])
                i = j
                continue
            if src.startswith("\\verb", i) and i + 5 < n and not src[i + 5].isalpha():
                k = i + 5
                if src[k] == "*":
                    k += 1
                if k < n:
                    d = src[k]
                    j = src.find(d, k + 1)
                    j = n if j < 0 else j + 1
                    out.append(src[i:j])
                    i = j
                    continue
            handled = False
            for cmd in ("\\url{", "\\href{"):
                if src.startswith(cmd, i):
                    j = match_brace(src, i + len(cmd) - 1)
                    out.append(src[i:j])
                    i = j
                    handled = True
                    break
            if handled:
                continue
            out.append(src[i:i + 2])
            i += 2
            continue
        if c == "%":
            j = src.find("\n", i)
            if j < 0:
                break
            k = j + 1
            while k < n and src[k] in " \t":
                k += 1
            # keep a newline if the next line is blank (so a paragraph break survives)
            if k < n and src[k] == "\n":
                out.append("\n")
            i = k
            continue
        out.append(c)
        i += 1
    return "".join(out)


_META = re.compile(r"^%!\s*([A-Za-z][\w-]*)\s*:\s*(.*?)\s*$", re.M)


def read_metadata(src: str) -> dict:
    """Read `%! key: value` lines (LaTeX ignores them; the website reads them)."""
    meta: dict[str, str] = {}
    for m in _META.finditer(src):
        key = m.group(1).lower()
        val = m.group(2)
        if key in meta:
            meta[key] = meta[key] + "; " + val
        else:
            meta[key] = val
    return meta


# ---------------------------------------------------------------------------
# the converter
# ---------------------------------------------------------------------------

class TexConverter:
    """Convert LaTeX (body material) into HTML fragments.

    Parameters are callbacks so that the website can resolve citations,
    images and interactive visuals in its own way.
    """

    def __init__(
        self,
        *,
        base_dir: str = ".",
        source_name: str = "<string>",
        macros: dict | None = None,
        environments: dict | None = None,
        theorems: dict | None = None,
        cite=None,
        asset=None,
        visual=None,
        warn=None,
        number_sections: bool = False,
    ):
        self.base_dir = base_dir
        self.source_name = source_name
        self.macros = dict(macros or {})
        self.environments = dict(environments or {})
        self.theorems = dict(DEFAULT_THEOREMS)
        if theorems:
            self.theorems.update(theorems)
        self.cite_cb = cite
        self.asset_cb = asset
        self.visual_cb = visual
        self.warn_cb = warn
        self.number_sections = number_sections
        self.counters: dict[str, int] = {}
        self.labels: dict[str, tuple[str, str, str]] = {}
        self.eq_labels: set[str] = set()
        self.footnotes: list[str] = []
        self.sections: list[tuple[int, str, str, str]] = []
        self._ids: set[str] = set()
        self._label_ctx: tuple[str, str, str] | None = None
        self._caption: str | None = None
        self._caption_first = False
        self._in_float: str | None = None
        self._float_has_content = False
        self._expansions = 0
        self._line_offsets: list[int] | None = None
        self._src_for_lines = ""
        self.has_math = False
        self.placeholders: set[str] = set()

    # -- diagnostics ---------------------------------------------------
    def warn(self, msg: str):
        if self.warn_cb:
            self.warn_cb(f"{self.source_name}: {msg}")

    # -- ids -----------------------------------------------------------
    def unique_id(self, base: str) -> str:
        base = base or "x"
        cand = base
        k = 2
        while cand in self._ids:
            cand = f"{base}-{k}"
            k += 1
        self._ids.add(cand)
        return cand

    def step(self, counter: str) -> int:
        self.counters[counter] = self.counters.get(counter, 0) + 1
        return self.counters[counter]

    # -- public API ----------------------------------------------------
    def convert(self, src: str) -> str:
        """Convert body material (several paragraphs) to HTML."""
        items = self.scan(src, in_group=False)
        out = self.assemble(items)
        return self.finish(out)

    def il(self, src: str) -> str:
        """Inline conversion without resolving references (used internally)."""
        items = self.scan(src, in_group=True)
        parts = []
        for kind, h in items:
            if kind == "p":
                parts.append(" ")
            else:
                parts.append(h)
        return "".join(parts).strip()

    def inline(self, src: str) -> str:
        """Convert a short piece (title, caption, bib field) to inline HTML."""
        return self.finish(self.il(src)).strip()

    # Inline math and what is attached to it ("$5$," or "$k$-positive"): a browser may break the line
    # between a typeset formula and the following character, so the two are kept together.
    MATH_TAIL = re.compile(r'(?<!<span class="nowrap">)(<span class="math inline">\\\((?:(?!\\\)</span>).)*\\\)</span>)'
                           r'((?:-[A-Za-z]+[,.;:!?)\]]*)|[,.;:!?)\]]+)', re.S)

    def finish(self, out: str) -> str:
        """Resolve forward references (\\ref to labels defined later) and keep punctuation with inline math."""
        def rep(m):
            mode, key = m.group(1), m.group(2)
            return self.render_ref(mode, key)
        out = re.sub(r"\x00REF:(\w+):([^\x00]*)\x00", rep, out)
        return self.MATH_TAIL.sub(r'<span class="nowrap">\1\2</span>', out)

    def footnotes_html(self) -> str:
        if not self.footnotes:
            return ""
        lis = "".join(
            f'<li id="fn-{k}">{fn} <a class="fn-back" href="#fnref-{k}" aria-label="Back to text">↩</a></li>'
            for k, fn in enumerate(self.footnotes, 1)
        )
        return f'<section class="footnotes" aria-label="Footnotes"><ol>{lis}</ol></section>'

    def toc_html(self) -> str:
        if not self.sections:
            return ""
        lis = []
        for level, sid, title, num in self.sections:
            if level > 3:
                continue
            label = (num + " " if num else "") + title
            lis.append(f'<li class="toc-l{level}"><a href="#{sid}">{label}</a></li>')
        return '<nav class="toc" aria-label="Contents"><ol>' + "".join(lis) + "</ol></nav>"

    # -- references ----------------------------------------------------
    def render_ref(self, mode: str, key: str) -> str:
        if key in self.labels:
            anchor, number, kind = self.labels[key]
            if mode in ("auto", "Auto"):
                kname = KIND_NAMES.get(kind, kind.capitalize()) if kind else ""
                text = f"{kname}\u00a0{number}" if number else kname
            elif mode == "name":
                text = number
            else:
                text = number or "?"
            return f'<a class="xref" href="#{esc_attr(anchor)}">{text}</a>'
        if key in self.eq_labels or mode == "eqref":
            # equations are numbered by MathJax; it resolves these in text, too
            if mode in ("auto", "Auto"):
                return f"Eq.\u00a0\\eqref{{{esc(key)}}}"
            if mode == "eqref":
                return f"\\eqref{{{esc(key)}}}"
            return f"\\ref{{{esc(key)}}}"
        self.warn(f"undefined reference '{key}'")
        return '<span class="xref missing">??</span>'

    # -- assembling items into paragraphs ------------------------------
    @staticmethod
    def assemble(items) -> str:
        out: list[str] = []
        buf: list[str] = []
        cont = False  # paragraph continues after a display block

        def flush():
            nonlocal buf, cont
            text = "".join(buf).strip()
            if text:
                cls = ' class="cont"' if cont else ""
                out.append(f"<p{cls}>{text}</p>")
            buf = []
            cont = False

        for kind, h in items:
            if kind == "t":
                buf.append(h)
            elif kind == "p":
                flush()
                cont = False
            elif kind in ("b", "d"):
                flush()
                out.append(h)
                cont = kind == "d"
        flush()
        return "\n".join(out)

    def blocks(self, src: str, in_group: bool = False) -> str:
        return self.assemble(self.scan(src, in_group=in_group))

    def blocks_tight(self, src: str) -> str:
        """Like blocks() but a single paragraph is returned without <p>."""
        items = self.scan(src, in_group=False)
        kinds = {k for k, _ in items if not (k == "t" and not _.strip())}
        if kinds <= {"t"}:
            return "".join(h for _, h in items).strip()
        return self.assemble(items)

    # -- argument parsing ----------------------------------------------
    @staticmethod
    def skip_ws(s: str, i: int) -> int:
        """Skip spaces and at most one newline (a blank line is left alone)."""
        n = len(s)
        first_nl = -1
        while i < n and s[i] in " \t\n":
            if s[i] == "\n":
                if first_nl >= 0:
                    return first_nl
                first_nl = i
            i += 1
        return i

    def opt(self, s: str, i: int):
        j = self.skip_ws(s, i)
        if j < len(s) and s[j] == "[":
            k = match_bracket(s, j)
            return s[j + 1:k - 1], k
        return None, i

    def arg(self, s: str, i: int):
        j = self.skip_ws(s, i)
        n = len(s)
        if j >= n:
            return "", j
        c = s[j]
        if c == "{":
            k = match_brace(s, j)
            return s[j + 1:k - 1], k
        if c == "\\":
            m = re.match(r"\\([A-Za-z@]+|.)", s[j:])
            if m:
                return m.group(0), j + len(m.group(0))
        if c == "}":
            return "", j
        return c, j + 1

    @staticmethod
    def star(s: str, i: int):
        if i < len(s) and s[i] == "*":
            return True, i + 1
        return False, i

    # -- the scanner ---------------------------------------------------
    def scan(self, s: str, in_group: bool = False) -> list[tuple[str, str]]:
        out: list[tuple[str, str]] = []
        text: list[str] = []
        i, n = 0, len(s)

        def flush_text():
            if text:
                out.append(("t", "".join(text)))
                text.clear()

        while i < n:
            c = s[i]
            if c == "\\":
                flush_text()
                i, s, n = self.command(s, i, out, in_group)
                continue
            if c == "{":
                flush_text()
                k = match_brace(s, i)
                inner = s[i + 1:k - 1]
                out.extend(self.scan(inner, in_group=True))
                i = k
                continue
            if c == "}":
                i += 1
                continue
            if c == "$":
                flush_text()
                if s.startswith("$$", i):
                    j = s.find("$$", i + 2)
                    j = n if j < 0 else j
                    self.emit_math(out, s[i + 2:j], display=True)
                    i = j + 2
                else:
                    j = i + 1
                    while j < n and not (s[j] == "$" and s[j - 1] != "\\"):
                        j += 1
                    self.emit_math(out, s[i + 1:j], display=False)
                    i = j + 1
                continue
            if c == "\n":
                j = i + 1
                blank = False
                while j < n and s[j] in " \t\n":
                    if s[j] == "\n":
                        blank = True
                    j += 1
                if blank:
                    flush_text()
                    out.append(("p", ""))
                else:
                    text.append(" ")
                i = j
                continue
            if c in " \t":
                j = i
                while j < n and s[j] in " \t":
                    j += 1
                text.append(" ")
                i = j
                continue
            if c == "~":
                text.append("\u00a0")
                i += 1
                continue
            if c == "-":
                if s.startswith("---", i):
                    text.append("—")
                    i += 3
                elif s.startswith("--", i):
                    text.append("–")
                    i += 2
                else:
                    text.append("-")
                    i += 1
                continue
            if c == "`":
                if s.startswith("``", i):
                    text.append("“")
                    i += 2
                else:
                    text.append("‘")
                    i += 1
                continue
            if c == "'":
                if s.startswith("''", i):
                    text.append("”")
                    i += 2
                else:
                    text.append("’")
                    i += 1
                continue
            if c == "&":
                text.append("&amp;")
                i += 1
                continue
            if c == "<":
                text.append("&lt;")
                i += 1
                continue
            if c == ">":
                text.append("&gt;")
                i += 1
                continue
            if c == "%":  # stray comment (if comments were not stripped)
                j = s.find("\n", i)
                i = n if j < 0 else j + 1
                continue
            text.append(c)
            i += 1
        flush_text()
        return out

    # -- math ----------------------------------------------------------
    def emit_math(self, out, tex: str, display: bool, env: str | None = None):
        self.has_math = True
        for lab in re.findall(r"\\label\{([^}]*)\}", tex):
            self.eq_labels.add(lab)
        if env:
            body = f"\\begin{{{env}}}{tex}\\end{{{env}}}"
            out.append(("d", f'<div class="math display">{esc(body)}</div>'))
        elif display:
            out.append(("d", f'<div class="math display">\\[{esc(tex)}\\]</div>'))
        else:
            out.append(("t", f'<span class="math inline">\\({esc(tex)}\\)</span>'))

    # -- commands ------------------------------------------------------
    def command(self, s: str, i: int, out, in_group: bool):
        """Handle the control sequence at s[i] == '\\'. Returns (i, s, n)."""
        n = len(s)
        if i + 1 >= n:
            return n, s, n
        nxt = s[i + 1]
        if not (nxt.isalpha() or nxt == "@"):
            return self.control_symbol(s, i, out), s, n
        m = re.match(r"[A-Za-z@]+", s[i + 1:])
        name = m.group(0)
        j = i + 1 + len(name)
        # control words swallow the following spaces (and one newline)
        k = j
        while k < n and s[k] in " \t":
            k += 1
        if k < n and s[k] == "\n":
            k2 = k + 1
            while k2 < n and s[k2] in " \t":
                k2 += 1
            if not (k2 < n and s[k2] == "\n"):
                k = k2
        after_space = k

        # user macros first
        if name in self.macros:
            self._expansions += 1
            if self._expansions > 20000:
                self.warn(f"macro expansion limit reached at \\{name}")
                return after_space, s, n
            nargs, default, body = self.macros[name]
            args = []
            pos = j
            if nargs:
                start = 0
                if default is not None:
                    o, pos = self.opt(s, pos)
                    args.append(default if o is None else o)
                    start = 1
                for _ in range(start, nargs):
                    a, pos = self.arg(s, pos)
                    args.append(a)
            else:
                pos = after_space
            expanded = body
            for idx in range(len(args), 0, -1):
                expanded = expanded.replace(f"#{idx}", args[idx - 1])
            expanded = expanded.replace("##", "#")
            s = s[:i] + expanded + s[pos:]
            return i, s, len(s)

        handler = getattr(self, "cmd_" + name, None)
        if handler is not None:
            return handler(s, j, out, in_group), s, n

        if name == "begin":
            return self.begin(s, j, out), s, n
        if name == "texttt":
            a, pos = self.arg(s, j)
            out.append(("t", "<code>" + self.code_text(a) + "</code>"))
            return pos, s, n
        if name in INLINE_WRAP:
            a, pos = self.arg(s, j)
            o, c = INLINE_WRAP[name]
            out.append(("t", o + self.il(a) + c))
            return pos, s, n
        if name in SWITCHES:
            o, c = SWITCHES[name]
            rest = s[after_space:]
            if in_group:
                inner = self.il(rest)
                out.append(("t", o + inner + c))
                return n, s, n
            if name not in ("tiny", "scriptsize", "footnotesize", "small", "normalsize",
                            "large", "Large", "LARGE", "huge", "Huge"):
                self.warn(f"\\{name} outside a group affects the rest of the text; ignored")
            return after_space, s, n
        if name in SYMBOLS:
            if name == "today":
                out.append(("t", _dt.date.today().strftime("%B %-d, %Y")))
            else:
                out.append(("t", SYMBOLS[name]))
            pos = after_space
            if pos < n and s.startswith("{}", pos):
                pos += 2
            return pos, s, n
        if name in SECTION_LEVELS or name in ("paragraph", "subparagraph"):
            return self.section(name, s, j, out), s, n
        if name in CITE_COMMANDS:
            return self.cite(CITE_COMMANDS[name], s, j, out), s, n
        if name in REF_COMMANDS:
            starred, pos = self.star(s, j)
            key, pos = self.arg(s, pos)
            mode = REF_COMMANDS[name]
            for k2 in [x.strip() for x in key.split(",") if x.strip()]:
                out.append(("t", f"\x00REF:{mode}:{k2}\x00"))
            return pos, s, n
        if name in DROP_WITH_ARGS:
            starred, pos = self.star(s, j)
            _, pos = self.opt(s, pos)
            for _ in range(DROP_WITH_ARGS[name]):
                _, pos = self.arg(s, pos)
            if name == "label":
                a, _ = self.arg(s, j)
                self.set_label(a)
            return pos, s, n
        if name in IGNORE:
            return after_space, s, n
        if name == "today":
            out.append(("t", _dt.date.today().strftime("%B %-d, %Y")))
            return after_space, s, n

        # unknown command: keep a braced argument if there is one
        pos = after_space
        if pos < n and s[pos] in "[{":
            self.warn(f"unknown command \\{name}; kept its argument")
            if s[pos] == "[":
                _, pos = self.opt(s, pos)
            if pos < n and s[pos] == "{":
                a, pos = self.arg(s, pos)
                out.extend(self.scan(a, in_group=True))
        else:
            self.warn(f"unknown command \\{name}; dropped")
        return pos, s, n

    def control_symbol(self, s: str, i: int, out) -> int:
        n = len(s)
        ch = s[i + 1]
        if ch == "\\":
            j = i + 2
            starred, j = self.star(s, j)
            o, j2 = self.opt(s, j)
            if o is not None and re.fullmatch(r"\s*[-\d.]+\s*\w+\s*", o):
                j = j2
            out.append(("t", "<br>"))
            return j
        if ch == "(":
            j = s.find("\\)", i + 2)
            j = n if j < 0 else j
            self.emit_math(out, s[i + 2:j], display=False)
            return j + 2
        if ch == "[":
            j = i + 2
            while True:
                j = s.find("\\]", j)
                if j < 0:
                    j = n
                    break
                # make sure the backslash is not itself escaped
                b = j
                cnt = 0
                while b > 0 and s[b - 1] == "\\":
                    cnt += 1
                    b -= 1
                if cnt % 2 == 0:
                    break
                j += 2
            self.emit_math(out, s[i + 2:j], display=True)
            return j + 2
        if ch in ACCENTS:
            a, j = self.arg(s, i + 2)
            base = a
            if base in ("\\i", "\\j"):
                base = base[1]
            base_html = self.il(base) if base.startswith("\\") else esc(base)
            if not base_html:
                base_html = "\u00a0"
            text = unicodedata.normalize("NFC", base_html[0] + ACCENTS[ch]) + base_html[1:]
            out.append(("t", text))
            return j
        if ch in ESCAPED_CHARS:
            out.append(("t", ESCAPED_CHARS[ch]))
            return i + 2
        if ch == "\n":
            out.append(("t", " "))
            return i + 2
        out.append(("t", esc(ch)))
        return i + 2

    @staticmethod
    def code_text(a: str) -> str:
        """Typewriter text: keep quotes and dashes as typed, resolve escapes."""
        a = a.replace("\\textbackslash{}", "\x01").replace("\\textbackslash", "\x01")
        a = a.replace("\\textasciitilde{}", "~").replace("\\textasciitilde", "~")
        a = re.sub(r"\\([_%&#{}$ ])", r"\1", a)
        a = a.replace("~", "\u00a0").replace("\x01", "\\")
        return esc(a)

    # letter-named accents (\c{c}, \v{s}, ...) reach here as words
    def _letter_accent(self, mark, s, j, out):
        a, pos = self.arg(s, j)
        base = a
        if base in ("\\i", "\\j"):
            base = base[1]
        base_html = esc(base) if not base.startswith("\\") else self.il(base)
        if not base_html:
            base_html = "\u00a0"
        out.append(("t", unicodedata.normalize("NFC", base_html[0] + mark) + base_html[1:]))
        return pos

    def cmd_c(self, s, j, out, g):
        return self._letter_accent("\u0327", s, j, out)

    def cmd_v(self, s, j, out, g):
        return self._letter_accent("\u030c", s, j, out)

    def cmd_u(self, s, j, out, g):
        return self._letter_accent("\u0306", s, j, out)

    def cmd_H(self, s, j, out, g):
        return self._letter_accent("\u030b", s, j, out)

    def cmd_k(self, s, j, out, g):
        return self._letter_accent("\u0328", s, j, out)

    def cmd_r(self, s, j, out, g):
        return self._letter_accent("\u030a", s, j, out)

    def cmd_d(self, s, j, out, g):
        return self._letter_accent("\u0323", s, j, out)

    def cmd_b(self, s, j, out, g):
        return self._letter_accent("\u0331", s, j, out)

    # -- labels --------------------------------------------------------
    def set_label(self, key: str):
        key = key.strip()
        if not key:
            return
        if self._label_ctx is None:
            anchor = self.unique_id(slugify(key))
            self.labels[key] = (anchor, "", "")
            return
        anchor, number, kind = self._label_ctx
        self.labels[key] = (anchor, number, kind)

    # -- sectioning ----------------------------------------------------
    def section(self, name: str, s: str, j: int, out) -> int:
        starred, pos = self.star(s, j)
        short, pos = self.opt(s, pos)
        title_src, pos = self.arg(s, pos)
        title = self.il(title_src)
        if name in ("paragraph", "subparagraph"):
            out.append(("p", ""))
            out.append(("t", f'<strong class="runin">{title}</strong> '))
            return pos
        level = SECTION_LEVELS[name]
        number = ""
        if self.number_sections and not starred:
            if level == 2:
                sec = self.step("section")
                self.counters["subsection"] = 0
                self.counters["subsubsection"] = 0
                number = str(sec)
            elif level == 3:
                sub = self.step("subsection")
                self.counters["subsubsection"] = 0
                number = f"{self.counters.get('section', 0)}.{sub}"
            else:
                sss = self.step("subsubsection")
                number = f"{self.counters.get('section', 0)}.{self.counters.get('subsection', 0)}.{sss}"
        sid = self.unique_id(slugify(plain_text(title)))
        self.sections.append((level, sid, title, number))
        self._label_ctx = (sid, number or plain_text(title), "section")
        num_html = f'<span class="secnum">{number}</span> ' if number else ""
        out.append(("b", f'<h{level} id="{sid}">{num_html}{title}</h{level}>'))
        return pos

    # -- citations -----------------------------------------------------
    def cite(self, mode: str, s: str, j: int, out) -> int:
        starred, pos = self.star(s, j)
        o1, pos = self.opt(s, pos)
        o2, pos = self.opt(s, pos)
        keys, pos = self.arg(s, pos)
        pre, post = "", ""
        if o2 is not None:
            pre, post = o1 or "", o2
        elif o1 is not None:
            post = o1
        keylist = [k.strip() for k in keys.split(",") if k.strip()]
        if self.cite_cb is None:
            out.append(("t", "[" + ", ".join(esc(k) for k in keylist) + "]"))
            return pos
        out.append(("t", self.cite_cb(keylist, self.il(pre) if pre else "",
                                      self.il(post) if post else "", mode)))
        return pos

    # -- assorted commands -------------------------------------------
    def cmd_href(self, s, j, out, g):
        url, pos = self.arg(s, j)
        text, pos = self.arg(s, pos)
        url = url.replace("\\%", "%").replace("\\#", "#").replace("\\_", "_").replace("\\&", "&").strip()
        out.append(("t", f'<a href="{esc_attr(url)}">{self.il(text)}</a>'))
        return pos

    def cmd_url(self, s, j, out, g):
        url, pos = self.arg(s, j)
        url = url.replace("\\%", "%").replace("\\#", "#").replace("\\_", "_").replace("\\&", "&").strip()
        shown = re.sub(r"^https?://", "", url).rstrip("/")
        out.append(("t", f'<a class="url" href="{esc_attr(url)}">{esc(shown)}</a>'))
        return pos

    def cmd_email(self, s, j, out, g):
        addr, pos = self.arg(s, j)
        addr = addr.strip()
        if "[AT]" in addr:   # written to keep it from address harvesters: show it, don't link it
            out.append(("t", f'<span class="email">{esc(addr)}</span>'))
        else:
            out.append(("t", f'<a href="mailto:{esc_attr(addr)}">{esc(addr)}</a>'))
        return pos

    def cmd_verb(self, s, j, out, g):
        n = len(s)
        starred, pos = self.star(s, j)
        if pos >= n:
            return pos
        d = s[pos]
        k = s.find(d, pos + 1)
        k = n if k < 0 else k
        out.append(("t", f"<code>{esc(s[pos + 1:k])}</code>"))
        return k + 1

    def cmd_footnote(self, s, j, out, g):
        _, pos = self.opt(s, j)
        a, pos = self.arg(s, pos)
        saved = self._label_ctx
        k = len(self.footnotes) + 1
        self._label_ctx = (f"fn-{k}", str(k), "footnote")
        body = self.il(a)
        self._label_ctx = saved
        self.footnotes.append(body)
        out.append(("t", f'<sup class="fnref"><a id="fnref-{k}" href="#fn-{k}">{k}</a></sup>'))
        return pos

    def cmd_par(self, s, j, out, g):
        out.append(("p", ""))
        return j

    def cmd_end(self, s, j, out, g):
        name, pos = self.arg(s, j)
        self.warn(f"stray \\end{{{name}}}")
        return pos

    def cmd_newline(self, s, j, out, g):
        out.append(("t", "<br>"))
        return j

    def cmd_textcolor(self, s, j, out, g):
        _, pos = self.opt(s, j)
        color, pos = self.arg(s, pos)
        text, pos = self.arg(s, pos)
        color = re.sub(r"[^#\w]", "", color)
        out.append(("t", f'<span style="color:{esc_attr(color)}">{self.il(text)}</span>'))
        return pos

    def cmd_hspace(self, s, j, out, g):
        starred, pos = self.star(s, j)
        _, pos = self.arg(s, pos)
        out.append(("t", " "))
        return pos

    def cmd_caption(self, s, j, out, g):
        short, pos = self.opt(s, j)
        a, pos = self.arg(s, pos)
        if self._in_float:
            kind = self._in_float
            num = self.step(kind)
            anchor = self.unique_id(f"{kind}-{num}")
            self._label_ctx = (anchor, str(num), kind)
            self._caption = (anchor, num, self.il(a))
            self._caption_first = not self._float_has_content
        else:
            out.append(("t", f'<span class="caption">{self.il(a)}</span>'))
        return pos

    def cmd_includegraphics(self, s, j, out, g):
        starred, pos = self.star(s, j)
        opts, pos = self.opt(s, pos)
        path, pos = self.arg(s, pos)
        path = path.strip()
        style = ""
        if opts:
            m = re.search(r"width\s*=\s*([\d.]*)\s*\\(linewidth|textwidth|columnwidth|hsize)", opts)
            if m:
                frac = float(m.group(1) or 1)
                style = f' style="width:{min(frac, 1) * 100:.0f}%"'
            else:
                m = re.search(r"width\s*=\s*([\d.]+)\s*(cm|mm|in|pt)", opts)
                if m:
                    val = float(m.group(1))
                    px = val * {"cm": 37.8, "mm": 3.78, "in": 96, "pt": 1.33}[m.group(2)]
                    style = f' style="width:{px:.0f}px"'
                m2 = re.search(r"scale\s*=\s*([\d.]+)", opts)
                if m2 and not style:
                    style = f' style="width:{min(float(m2.group(1)), 1) * 100:.0f}%"'
        url = self.asset_cb(path, self.base_dir) if self.asset_cb else path
        if url is None:
            self.warn(f"image not found: {path}")
            out.append(("t", f'<span class="missing-image">[missing image: {esc(path)}]</span>'))
            return pos
        alt = os.path.splitext(os.path.basename(path))[0].replace("-", " ").replace("_", " ")
        self._float_has_content = True
        out.append(("t", f'<img src="{esc_attr(url)}" alt="{esc_attr(alt)}" loading="lazy"{style}>'))
        return pos

    def cmd_visual(self, s, j, out, g):
        opts, pos = self.opt(s, j)
        name, pos = self.arg(s, pos)
        name = name.strip()
        self._float_has_content = True
        if self.visual_cb:
            out.append(("b", self.visual_cb(name, opts or "")))
        else:
            out.append(("b", f'<div class="visual" data-visual="{esc_attr(name)}"></div>'))
        return pos

    def cmd_publications(self, s, j, out, g):
        _, pos = self.opt(s, j)
        out.append(("b", "\x00PUBLICATIONS\x00"))
        self.placeholders.add("PUBLICATIONS")
        return pos

    def cmd_software(self, s, j, out, g):
        key, pos = self.arg(s, j)
        out.append(("b", f"\x00SOFTWARE:{key.strip()}\x00"))
        self.placeholders.add("SOFTWARE")
        return pos

    def cmd_tableofcontents(self, s, j, out, g):
        out.append(("b", "\x00TOC\x00"))
        self.placeholders.add("TOC")
        return j

    def cmd_item(self, s, j, out, g):  # stray \item outside a list
        _, pos = self.opt(s, j)
        out.append(("t", "• "))
        return pos

    def cmd_input(self, s, j, out, g):
        a, pos = self.arg(s, j)
        content = self.read_input(a)
        if content is None:
            return pos
        out.extend(self.scan(content, in_group=False))
        return pos

    cmd_include = cmd_input
    cmd_subfile = cmd_input

    def read_input(self, name: str) -> str | None:
        name = name.strip()
        cands = [name, name + ".tex"]
        for c in cands:
            p = os.path.join(self.base_dir, c)
            if os.path.isfile(p):
                with open(p, encoding="utf-8") as fh:
                    return strip_comments(fh.read())
        self.warn(f"\\input file not found: {name}")
        return None

    # \newcommand and friends inside the body
    def cmd_newcommand(self, s, j, out, g):
        return self.define_macro(s, j)

    cmd_renewcommand = cmd_newcommand
    cmd_providecommand = cmd_newcommand
    cmd_DeclareRobustCommand = cmd_newcommand

    def cmd_def(self, s, j, out, g):
        return self.define_def(s, j)

    def cmd_DeclareMathOperator(self, s, j, out, g):
        return self.define_operator(s, j)

    def cmd_newtheorem(self, s, j, out, g):
        return self.define_theorem(s, j)

    def cmd_newenvironment(self, s, j, out, g):
        return self.define_environment(s, j)

    cmd_renewenvironment = cmd_newenvironment

    # -- definitions -----------------------------------------------------
    def define_macro(self, s: str, j: int) -> int:
        starred, pos = self.star(s, j)
        name, pos = self.arg(s, pos)
        name = name.strip().lstrip("\\")
        nargs, pos = self.opt(s, pos)
        default, pos2 = self.opt(s, pos)
        if nargs is not None and default is not None:
            pos = pos2
        else:
            default = None
        body, pos = self.arg(s, pos)
        if name in WEB_COMMANDS or hasattr(self, "cmd_" + name) or name in INLINE_WRAP:
            # fallbacks for pdflatex (see macros.tex); the website keeps its own meaning
            return pos
        self.macros[name] = (int(nargs) if nargs and nargs.strip().isdigit() else 0, default, body)
        return pos

    def define_def(self, s: str, j: int) -> int:
        m = re.match(r"\s*\\([A-Za-z@]+)((?:#\d)*)\s*\{", s[j:])
        if not m:
            return j
        name = m.group(1)
        nargs = len(m.group(2)) // 2
        start = j + m.end() - 1
        end = match_brace(s, start)
        self.macros[name] = (nargs, None, s[start + 1:end - 1])
        return end

    def define_operator(self, s: str, j: int) -> int:
        starred, pos = self.star(s, j)
        name, pos = self.arg(s, pos)
        text, pos = self.arg(s, pos)
        name = name.strip().lstrip("\\")
        op = "\\operatorname*{" if starred else "\\operatorname{"
        self.macros[name] = (0, None, op + text + "}")
        return pos

    def define_theorem(self, s: str, j: int) -> int:
        starred, pos = self.star(s, j)
        env, pos = self.arg(s, pos)
        shared, pos = self.opt(s, pos)
        title, pos = self.arg(s, pos)
        _within, pos = self.opt(s, pos)
        env = env.strip()
        counter = shared.strip() if shared else env
        self.theorems[env] = (plain_text(self.il(title)), counter, not starred)
        return pos

    def define_environment(self, s: str, j: int) -> int:
        starred, pos = self.star(s, j)
        name, pos = self.arg(s, pos)
        nargs, pos = self.opt(s, pos)
        default, pos2 = self.opt(s, pos)
        if nargs is not None and default is not None:
            pos = pos2
        else:
            default = None
        begin, pos = self.arg(s, pos)
        end, pos = self.arg(s, pos)
        self.environments[name.strip()] = (
            int(nargs) if nargs and nargs.strip().isdigit() else 0, default, begin, end)
        return pos

    # -- environments ----------------------------------------------------
    def begin(self, s: str, j: int, out) -> int:
        name, pos = self.arg(s, j)
        name = name.strip()
        body_end, after = find_env_end(s, pos, name)
        body = s[pos:body_end]

        if name in MATH_ENVS:
            if name == "math":
                self.emit_math(out, body, display=False)
            elif name == "displaymath":
                self.emit_math(out, body, display=True)
            else:
                self.emit_math(out, body, display=True, env=name)
            return after
        if name == "document":
            out.extend(self.scan(body))
            return after
        if name in self.environments:
            nargs, default, b, e = self.environments[name]
            args = []
            p = 0
            if nargs:
                start = 0
                if default is not None:
                    o, p = self.opt(body, 0)
                    args.append(default if o is None else o)
                    start = 1
                for _ in range(start, nargs):
                    a, p = self.arg(body, p)
                    args.append(a)
            bb = b
            for idx in range(len(args), 0, -1):
                bb = bb.replace(f"#{idx}", args[idx - 1])
            out.extend(self.scan(bb + body[p:] + e))
            return after
        handler = getattr(self, "env_" + re.sub(r"\W", "_", name), None)
        if handler is not None:
            handler(name, body, out)
            return after
        if name in self.theorems:
            self.env_theorem(name, body, out)
            return after
        if name in VERB_ENVS:
            self.env_verbatim(name, body, out)
            return after
        self.warn(f"unknown environment '{name}'; rendered its content")
        out.append(("b", f'<div class="env-{esc_attr(slugify(name))}">{self.blocks(body)}</div>'))
        return after

    # lists
    def split_items(self, body: str) -> list[tuple[str | None, str]]:
        items: list[tuple[str | None, str]] = []
        positions = []
        i, n = 0, len(body)
        depth = 0
        while i < n:
            c = body[i]
            if c == "\\":
                if body.startswith("\\begin", i):
                    m = re.match(r"\\begin\s*\{([^}]*)\}", body[i:])
                    if m:
                        _, after = find_env_end(body, i + m.end(), m.group(1))
                        i = after
                        continue
                if body.startswith("\\item", i) and not (i + 5 < n and body[i + 5].isalpha()) and depth == 0:
                    positions.append(i)
                    i += 5
                    continue
                i += 2
                continue
            if c == "{":
                i = match_brace(body, i)
                continue
            if c == "$":
                if body.startswith("$$", i):
                    j = body.find("$$", i + 2)
                    i = n if j < 0 else j + 2
                else:
                    j = i + 1
                    while j < n and not (body[j] == "$" and body[j - 1] != "\\"):
                        j += 1
                    i = j + 1
                continue
            i += 1
        for idx, p in enumerate(positions):
            end = positions[idx + 1] if idx + 1 < len(positions) else n
            chunk = body[p + 5:end]
            label, k = self.opt(chunk, 0)
            items.append((label, chunk[k:] if label is not None else chunk))
        return items

    def env_itemize(self, name, body, out):
        lis = []
        for label, content in self.split_items(body):
            inner = self.blocks_tight(content)
            if label is not None:
                lis.append(f'<li class="custom"><span class="item-label">{self.il(label)}</span> {inner}</li>')
            else:
                lis.append(f"<li>{inner}</li>")
        out.append(("b", "<ul>" + "".join(lis) + "</ul>"))

    env_compactitem = env_itemize

    def env_enumerate(self, name, body, out):
        opts, k = self.opt(body, 0)
        if opts is not None:
            body = body[k:]
        typ = ""
        if opts:
            if "\\alph" in opts:
                typ = ' type="a"'
            elif "\\Alph" in opts:
                typ = ' type="A"'
            elif "\\roman" in opts:
                typ = ' type="i"'
            elif "\\Roman" in opts:
                typ = ' type="I"'
        lis = []
        for label, content in self.split_items(body):
            inner = self.blocks_tight(content)
            if label is not None:
                lis.append(f'<li class="custom"><span class="item-label">{self.il(label)}</span> {inner}</li>')
            else:
                lis.append(f"<li>{inner}</li>")
        out.append(("b", f"<ol{typ}>" + "".join(lis) + "</ol>"))

    env_compactenum = env_enumerate

    def env_description(self, name, body, out):
        parts = []
        for label, content in self.split_items(body):
            parts.append(f"<dt>{self.il(label or '')}</dt><dd>{self.blocks_tight(content)}</dd>")
        out.append(("b", "<dl>" + "".join(parts) + "</dl>"))

    def env_quote(self, name, body, out):
        out.append(("b", f"<blockquote>{self.blocks(body)}</blockquote>"))

    env_quotation = env_quote
    env_verse = env_quote

    def env_center(self, name, body, out):
        out.append(("b", f'<div class="center">{self.blocks(body)}</div>'))

    env_flushleft = env_center
    env_flushright = env_center

    def env_abstract(self, name, body, out):
        out.append(("b", f'<div class="abstract">{self.blocks(body)}</div>'))

    def env_minipage(self, name, body, out):
        _, k = self.opt(body, 0)
        _, k = self.arg(body, k)
        out.append(("b", f'<div class="minipage">{self.blocks(body[k:])}</div>'))

    def env_small(self, name, body, out):
        out.append(("b", f'<div class="small">{self.blocks(body)}</div>'))

    env_footnotesize = env_small

    def env_verbatim(self, name, body, out):
        lang = ""
        if name == "lstlisting":
            opts, k = self.opt(body, 0)
            if opts is not None:
                body = body[k:]
                m = re.search(r"language\s*=\s*\{?([\w+#-]+)", opts)
                if m:
                    lang = m.group(1).lower()
        elif name == "minted":
            opts, k = self.opt(body, 0)
            if opts is not None:
                body = body[k:]
            a, k = self.arg(body, 0)
            lang = a.strip().lower()
            body = body[k:]
        elif name == "comment":
            return
        body = body.strip("\n")
        cls = f' class="language-{esc_attr(lang)}"' if lang else ""
        out.append(("b", f"<pre><code{cls}>{esc(body)}</code></pre>"))

    env_Verbatim = env_verbatim
    env_lstlisting = env_verbatim
    env_minted = env_verbatim
    env_comment = env_verbatim

    def env_proof(self, name, body, out):
        opt, k = self.opt(body, 0)
        if opt is not None:
            body = body[k:]
            head = self.il(opt)
        else:
            head = "Proof"
        items = [("t", f'<em class="proof-head">{head}.</em> ')]
        items += self.scan(body)
        items.append(("t", ' <span class="qed" aria-label="end of proof">∎</span>'))
        out.append(("b", f'<div class="proof">{self.assemble(items)}</div>'))

    def env_theorem(self, name, body, out):
        title, counter, numbered = self.theorems.get(name, (name.capitalize(), name, True))
        opt, k = self.opt(body, 0)
        if opt is not None:
            body = body[k:]
        number = ""
        if numbered:
            number = str(self.step(counter))
        anchor = self.unique_id(f"{slugify(name)}-{number}" if number else slugify(name))
        saved = self._label_ctx
        self._label_ctx = (anchor, number, title)
        head = f'<span class="thm-head">{esc(title)}{(" " + number) if number else ""}</span>'
        if opt is not None:
            head += f' <span class="thm-note">({self.il(opt)})</span>'
        items = [("t", head + '<span class="thm-head">.</span> ')]
        items += self.scan(body)
        self._label_ctx = saved
        kind = slugify(name)
        out.append(("b", f'<div class="theorem thm-{kind}" id="{anchor}">{self.assemble(items)}</div>'))

    def _float(self, kind: str, body: str, out, extra_class=""):
        opts, k = self.opt(body, 0)
        if opts is not None:
            body = body[k:]
        saved = (self._in_float, self._caption, self._caption_first, self._label_ctx)
        self._in_float = kind
        self._caption = None
        self._caption_first = False
        self._float_has_content = False
        inner = self.blocks(body)
        caption = self._caption
        cap_first = self._caption_first
        self._in_float, self._caption, self._caption_first, self._label_ctx = saved
        if caption:
            anchor, num, cap = caption
            label = KIND_NAMES[kind]
            figcap = f'<figcaption><span class="fig-label">{label} {num}.</span> {cap}</figcaption>'
            idattr = f' id="{anchor}"'
        else:
            figcap, idattr = "", ""
        cls = f"{kind}{extra_class}"
        if cap_first:
            html_ = f'<figure class="{cls}"{idattr}>{figcap}{inner}</figure>'
        else:
            html_ = f'<figure class="{cls}"{idattr}>{inner}{figcap}</figure>'
        out.append(("b", html_))

    def env_figure(self, name, body, out):
        self._float("figure", body, out, " wide" if name.endswith("*") else "")

    env_figure_ = env_figure
    env_wrapfigure = env_figure

    def env_table(self, name, body, out):
        self._float("table", body, out)

    env_table_ = env_table

    def env_subfigure(self, name, body, out):
        _, k = self.opt(body, 0)
        _, k = self.arg(body, k)
        out.append(("b", f'<div class="subfigure">{self.blocks(body[k:])}</div>'))

    # tables
    def split_top(self, s: str, sep: str) -> list[str]:
        """Split at top-level occurrences of `sep` ('&' or '\\\\')."""
        parts, cur = [], []
        i, n = 0, len(s)
        while i < n:
            c = s[i]
            if sep == "\\\\" and s.startswith("\\\\", i):
                parts.append("".join(cur))
                cur = []
                i += 2
                # optional [len]
                if i < n and s[i] == "[":
                    i = match_bracket(s, i)
                continue
            if c == "\\":
                if s.startswith("\\begin", i):
                    m = re.match(r"\\begin\s*\{([^}]*)\}", s[i:])
                    if m:
                        _, after = find_env_end(s, i + m.end(), m.group(1))
                        cur.append(s[i:after])
                        i = after
                        continue
                cur.append(s[i:i + 2])
                i += 2
                continue
            if c == "{":
                k = match_brace(s, i)
                cur.append(s[i:k])
                i = k
                continue
            if c == "$":
                j = i + 1
                while j < n and not (s[j] == "$" and s[j - 1] != "\\"):
                    j += 1
                cur.append(s[i:j + 1])
                i = j + 1
                continue
            if sep == "&" and c == "&":
                parts.append("".join(cur))
                cur = []
                i += 1
                continue
            cur.append(c)
            i += 1
        parts.append("".join(cur))
        return parts

    def env_tabular(self, name, body, out):
        k = 0
        if name in ("tabularx", "tabular*"):
            _, k = self.arg(body, k)
        _, k = self.opt(body, k)
        spec, k = self.arg(body, k)
        aligns = []
        for m in re.finditer(r"([lcrX])|[pmb]\{[^}]*\}", spec):
            aligns.append({"l": "left", "c": "center", "r": "right", "X": "left"}.get(m.group(1) or "l", "left"))
        rows_src = self.split_top(body[k:], "\\\\")
        rows_html = []
        rule_next = False
        for r in rows_src:
            rule_above = rule_next
            rule_next = False
            stripped = r.strip()
            # rules at the start of the row
            while True:
                m = re.match(r"\s*\\(hline|toprule|midrule|bottomrule|cline\{[^}]*\}|cmidrule(?:\([^)]*\))?\{[^}]*\})", stripped)
                if not m:
                    break
                rule_above = True
                stripped = stripped[m.end():].strip()
            if not stripped:
                if rule_above:
                    rule_next = True
                continue
            cells = self.split_top(stripped, "&")
            tds = []
            col = 0
            for cell in cells:
                cell = cell.strip()
                attrs = ""
                align = aligns[col] if col < len(aligns) else "left"
                span = 1
                m = re.match(r"\\multicolumn\s*\{(\d+)\}\s*\{([^}]*)\}\s*", cell)
                if m:
                    span = int(m.group(1))
                    a = re.search(r"[lcr]", m.group(2))
                    align = {"l": "left", "c": "center", "r": "right"}[a.group(0)] if a else align
                    content, _ = self.arg(cell, m.end())
                    cell = content
                    attrs += f' colspan="{span}"'
                if align != "left":
                    attrs += f' style="text-align:{align}"'
                tds.append(f"<td{attrs}>{self.il(cell)}</td>")
                col += span
            cls = ' class="rule"' if rule_above else ""
            rows_html.append(f"<tr{cls}>" + "".join(tds) + "</tr>")
        self._float_has_content = True
        out.append(("b", '<div class="table-wrap"><table>' + "".join(rows_html) + "</table></div>"))

    env_tabularx = env_tabular
    env_tabular_ = env_tabular
    env_array = env_tabular


# ---------------------------------------------------------------------------
# documents
# ---------------------------------------------------------------------------

class TexDocument:
    """A LaTeX source file: metadata, preamble definitions and body."""

    def __init__(self, path: str, shared_preamble: str = ""):
        self.path = path
        self.base_dir = os.path.dirname(os.path.abspath(path))
        with open(path, encoding="utf-8") as fh:
            self.raw = fh.read()
        self.meta = read_metadata(self.raw)
        src = strip_comments(self.raw)
        m = re.search(r"\\begin\{document\}", src)
        if m:
            end = re.search(r"\\end\{document\}", src[m.end():])
            self.preamble = src[:m.start()]
            self.body = src[m.end(): m.end() + end.start()] if end else src[m.end():]
        else:
            self.preamble = ""
            self.body = src
        self.shared_preamble = shared_preamble
        # \title{...} in the preamble as a fallback for metadata
        t = re.search(r"\\title\s*\{", self.preamble)
        if t and "title" not in self.meta:
            k = match_brace(self.preamble, t.end() - 1)
            self.meta["title_tex"] = self.preamble[t.end():k - 1]

    def converter(self, **kwargs) -> TexConverter:
        conv = TexConverter(base_dir=self.base_dir,
                            source_name=os.path.basename(self.path), **kwargs)
        load_definitions(conv, self.shared_preamble)
        load_definitions(conv, self.preamble)
        return conv


def load_definitions(conv: TexConverter, preamble: str):
    """Collect \\newcommand, \\newtheorem, ... (and follow \\input) in a preamble."""
    if not preamble:
        return
    s = preamble
    i, n = 0, len(s)
    pat = re.compile(r"\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|def|"
                     r"DeclareMathOperator|newtheorem|newenvironment|renewenvironment|"
                     r"input|include)(?![A-Za-z])")
    while True:
        m = pat.search(s, i)
        if not m:
            break
        name = m.group(1)
        j = m.end()
        if name in ("newcommand", "renewcommand", "providecommand", "DeclareRobustCommand"):
            i = conv.define_macro(s, j)
        elif name == "def":
            i = conv.define_def(s, j)
        elif name == "DeclareMathOperator":
            i = conv.define_operator(s, j)
        elif name == "newtheorem":
            i = conv.define_theorem(s, j)
        elif name in ("newenvironment", "renewenvironment"):
            i = conv.define_environment(s, j)
        else:  # \input / \include
            a, k = conv.arg(s, j)
            content = conv.read_input(a)
            if content:
                load_definitions(conv, content)
            i = k
        i = max(i, j)


def mathjax_macros(conv: TexConverter) -> dict:
    """User macros in the form MathJax expects (tex.macros)."""
    out = {}
    for name, (nargs, default, body) in conv.macros.items():
        if not re.fullmatch(r"[A-Za-z]+", name):
            continue
        if nargs:
            out[name] = [body, nargs, default] if default is not None else [body, nargs]
        else:
            out[name] = body
    return out
