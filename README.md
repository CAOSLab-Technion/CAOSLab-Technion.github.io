# CAOSLab website

Website of the Control, Approximation and Optimization Systems Lab (CAOSLab) at the
Technion. Research projects are written in LaTeX, publications live in one BibTeX
file, and a single Python script turns everything into a static site that GitHub
Pages serves. The idea is the one behind [jemdoc](https://jemdoc.jaboc.net/): write
plain-text sources, run one script, get clean pages. Here the source language is
LaTeX, and the same project file also compiles to a PDF with `pdflatex`.

## Quick start

```sh
python3 build.py            # builds the site into _site/
python3 build.py --serve    # preview at http://localhost:8000, rebuilds when a file changes
```

Python 3.11 or newer is all you need: no packages, no Node, no Ruby.
Pushing to `main` rebuilds and deploys the site automatically (see Deployment).

## Where things are

| What | File |
|---|---|
| Menu, lab name, PI bio and links, funding | `config.toml` |
| Research projects (one LaTeX file each) | `content/projects/*.tex` |
| Other pages written in LaTeX (e.g. Join us) | `content/pages/*.tex` |
| All lab publications | `content/publications.bib` |
| Works by others cited on project pages | `content/references.bib` |
| Members, alumni, student awards | `content/people.toml` |
| Websites of co-authors (linked in author lists) | `content/coauthors.toml` |
| Photos of the PI and members | `static/img/people/` |
| Software packages | `content/software.toml` |
| Courses | `content/teaching.toml` |
| Interactive course demos (Teaching page) | `content/demos.toml`, files in `static/demos/` |
| Lecture films (Teaching page) | `content/films.toml`, files in `static/films/` |
| News on the home page | `content/news.toml` |
| LaTeX macros shared by all pages and MathJax | `content/macros.tex` |
| Page layout | `templates/base.html` |
| Lab logo (header, favicons, link-preview image, logo kit for slides) | `static/img/logo/`, `static/img/favicon*`, `static/img/apple-touch-icon.png`, `static/img/og-image.png` |
| Styles, interactive figures, fonts, images | `static/` |
| Checks of the numbers behind six figures and the design of the cone-balanced models (not needed to build the site) | `tests/` |
| The generator | `build.py`, `lib/texhtml.py` (LaTeX), `lib/bibtex.py` |

## Adding a publication

Add a BibTeX entry to `content/publications.bib`. It appears on the Publications page
(newest first), on the home page if it is recent, and on the
page of every project it is tagged with. Visitors can copy or download the BibTeX of
each entry, of each project, or of everything.

A few extra fields steer the website; they are removed from the BibTeX that visitors
download:

```bibtex
@article{grussler2022variation,
  author  = {Grussler, Christian and Sepulchre, Rodolphe},
  title   = {Variation diminishing linear time-invariant systems},
  journal = {Automatica},
  volume  = {136},
  pages   = {109985},
  year    = {2022},
  doi     = {10.1016/j.automatica.2021.109985},
  arxiv   = {2006.10030},   % arXiv version of a published paper
  abbr    = {Automatica},   % short venue name for compact views
  project = {vd}            % project keys, comma separated
}
```

Other website fields: `pdf`, `code`, `slides`, `video`, `poster` (links) and
`status` (for example `Submitted for review` or `Accepted at ...`). Preprints use
`@misc` with `eprint`, `archivePrefix = {arXiv}` and `primaryClass`; once a paper is
published, turn it into `@article` or `@inproceedings` with its DOI. Lab members
(from `people.toml`) are underlined in author lists and link to their entry on the
People page; the PI is in bold. Co-authors listed in `content/coauthors.toml` link
to their websites (names are matched by first initial and last name).

A paper without a `project` field appears under "Other topics": on the research
page. Group such papers in `config.toml` under
`[[other_topics]]`.

## People and photos

Members, alumni and awards are in `content/people.toml`. Optional fields per member:
`photo` (for example `static/img/people/jane-doe.jpg`, shown as a circle), `bio`
(LaTeX allowed), `email` (shown as written, e.g. `name[AT]campus.technion.ac.il`),
`url`, `cosupervisor` and `cosupervisor_url`. Without a photo, the initials are
shown. Alumni can have `videos = [{ label = "Video I", href = "..." }]`. An award can
have a `url`: its name then links there (for example to the official announcement).
The PI's photo is set in `config.toml`.

## Writing a project page in LaTeX

Copy `content/projects/_template.tex` to `content/projects/<name>.tex`. The page
appears at `projects/<name>.html`. Lines that start with `%!` are read by the website
and ignored by LaTeX:

```latex
%! key: vd                     % matches project = {vd} in publications.bib
%! title: Variation diminishing systems
%! summary: One sentence for overviews and search engines.
%! order: 1                    % position on the research page
%! thumbnail: signchange       % interactive figure used as thumbnail
%! software: lripy; lrinorm    % packages from software.toml
%! collaborators: Name One; Name Two
```

The body is ordinary LaTeX. Supported:

* `\section`, `\subsection`, `\subsubsection`, `\paragraph`, paragraphs, `\\`
* `\emph`, `\textbf`, `\texttt`, `\textsc`, `\underline`, `\href`, `\url`,
  `\footnote`, accents (`\'e`, `\"o`, `\v{s}`, ...), `--`, `---`, quotes, `~`
* math: `$...$`, `\(...\)`, `\[...\]`, `equation`, `align`, `gather`, `multline`
  and their starred forms, typeset by MathJax, with `\label`, `\eqref`, `\ref`
* `itemize`, `enumerate`, `description`, `quote`, `center`, `abstract`
* `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `example`,
  `remark`, ... (also your own `\newtheorem`), `proof`
* `figure` and `table` with `\includegraphics`, `\caption`, `\label`, `\ref`,
  `\autoref`/`\cref`
* `tabular` with `\hline`, `\toprule`/`\midrule`/`\bottomrule`, `\multicolumn`
* `verbatim`, `lstlisting`, `minted`, `\verb`
* `\cite`, `\citep`, `\citet`, `\citeauthor`, `\citeyear`, with optional notes
  (`\cite[Thm.~2]{key}`). Lab papers and entries of `references.bib` both work;
  the page lists the project's papers numbered `[1]`, `[2]`, ... and adds every
  other cited work under "Other references".
* `\newcommand`, `\renewcommand`, `\DeclareMathOperator`, `\def`,
  `\newenvironment`, `\input`. Math macros are passed on to MathJax.

Website commands (they have harmless fallbacks in `macros.tex`, so the file still
compiles with `pdflatex`):

| Command | Effect on the website |
|---|---|
| `\visual{name}` | an interactive figure from `static/js/visuals/name.js` |
| `\publications` | the list of the project's papers (otherwise added at the end) |
| `\software{key}` | a software package from `software.toml` |
| `\lead{text}` | a slightly larger opening paragraph |
| `\email{address}` | a mailto link |

Images: put `name.svg` or `name.png` next to the `.tex` file (for example in
`content/projects/figures/`) and write `\includegraphics[width=.7\linewidth]{figures/name}`
without extension. The website picks the SVG or PNG; `pdflatex` picks a PDF or PNG.

Unknown commands do not break the build: their braced argument is kept and the
build prints a warning with the file name.

To get PDFs of the project pages: `make pdf` (needs a TeX installation).

## Interactive figures

Each figure is an ES module in `static/js/visuals/` that exports
`mount(element, {mode})`. The website loads it when the figure scrolls into view.
Interactive figures need the site to be served over http (GitHub Pages, or
`python3 build.py --serve` locally); opened straight from disk, everything else
works but the figures do not load.

Math in figure labels and status lines is typeset by MathJax, like the text.
`_common.js` provides `setMath(element, parts)` and `LabelLayer` (labels laid over
a canvas), where `parts` is a TeX string or a list of plain strings and `{ tex }`
objects, for example `['Input ', { tex: 'u' }]`.

* `signchange.js`: a signal before and after convolution with a kernel, with the
  number of sign changes. Gaussian and first-order-lag kernels are totally
  positive and never add sign changes; the bimodal and oscillating kernels can.
  Visitors can draw their own input.
* `lowrank-balls.js`: unit balls of the low-rank inducing Frobenius and spectral
  norms on diagonal 3x3 matrices, drawn exactly through their gauge functions
  (WebGL).
* `envelope.js`: the convex envelope of a non-convex function of one variable,
  `g(x) = x^4 - 2x^2 + 0.4x` (`g` itself for `|x| >= 1`, the chord `-1 + 0.4x`
  on `[-1, 1]`), through its conjugate `g*(m) = sup_x m x - g(x)`. Top: the
  highest line of slope `m` below `g`, `y = m x - g*(m)`, for a slope set by a
  slider. Bottom: the gaps from `g` and from the envelope down to that line, which
  vanish at the minimizers of `g(x) - m x` and `g**(x) - m x`.
  `tests/test_envelope.mjs` checks the closed form against a numerical lower convex
  hull, the conjugate and the touching points.
* `positivity-bt.js`: positivity destroyed by model order reduction. Balanced
  truncation of a series interconnection of ten first-order lags without its dead
  time, `G(z) = 0.4^9 z^9/(z-0.6)^10`, in discrete time. Ten compartments in a
  chain keep 60 % of their content per step; the output is what the last one will
  hold nine steps later (`C A^9 x`), which is the factor `z^9`. The full model is
  externally positive. Its truncation to order 1 is the exponential
  `0.0855 * 0.975^(k-1)`; orders 2, 3 and 4 have complex poles and a negative part
  (-31 % of the peak at order 2, -2.8 % at order 3, -0.37 % at order 4, where the
  H-infinity error is 0.32 % of `||G||`); order 5 is positive again. The figure
  stops at order 5, because the remaining Hankel singular values are below 1e-3.
  The status line gives the dip and the normalized H-infinity error
  `||G - Gr|| / ||G||` for each order.
* `cone-bt.js`: positive cone-balanced truncation (Theorem 2 and Algorithm 2 of
  the SIAM J. Control Optim. 2021 paper on second-order cone positive systems,
  carried over to discrete time with the Stein equation and the cone invariance
  condition `A'KA - gamma K <= 0`) next to balanced truncation, for the same chain
  with nine faster lags and one slow lag,
  `G(z) = 0.65^9 z^9/((z-0.35)^9 (z-0.97))`. Balanced truncation of order 2 has an
  error of 1.4 % but starts at -11 % of the peak; cone-balanced truncation stays
  positive at every order, with errors of 11.3 %, 3.6 %, 0.24 % and 0.021 % for
  orders 1 to 4 (balanced: 11.5 %, 1.4 %, 0.12 %, 0.006 %).
  * Why not the system of `positivity-bt.js`: a second-order cone certificate
    needs `|lambda_2|^2 <= gamma <= lambda_1^2` for a dominant real eigenvalue
    `lambda_1` of `A`. With ten equal eigenvalues only `gamma = 0.36` is left, and
    there the inequality forces a two-dimensional subspace on which `x'Kx = 0`,
    which a `K` with one negative eigenvalue cannot have. One slow lag is not
    enough either if the other lags stay at 0.6: with a slow lag at 0.97 the
    certificate exists up to six lags in total; ten lags need faster poles (0.35
    here; at 0.4 the certificate exists only by a small margin).
  * The cone-balanced models are embedded in `_cone-data.js`, which
    `tests/pcbt_design.py` generates: for each reduced order it sweeps `gamma`
    over the admissible interval, solves two semidefinite programs per value,
    keeps the `gamma` with the smallest error of that order and writes the reduced
    model in cone coordinates with the diagonal of its certificate. It documents
    how `K` is chosen for a given `gamma` (the paper leaves that open) and how the
    numerically negligible states are removed first. To change the example, edit
    `FAST`, `SLOW` or `ORDERS` there and run `python3 tests/pcbt_design.py --write`.
* `hankel-kpos.js`: balanced truncation of a Hankel k-positive system. The system
  `G(z) = 1/(z-0.9) + 1/(z-0.6) + 1/(z-0.5) - rho/(z-0.4) + 1/(z-0.3)` is Hankel
  k-positive but not (k+1)-positive for `rho = 4, 2.3, 1.1` (k = 1, 2, 3). Its
  k dominant first-order lags form a relaxation system (marked in the formula
  above the plot), and its truncations are relaxation systems, hence internally
  positive, exactly up to order k (Theorem 1 of the TAC 2022 paper on balanced
  truncation of k-positive systems, sharp here). For k = 2, 3 the reduced
  impulse responses stay positive beyond k; for k = 1 (`rho = 4` is the
  threshold, where `g_1 = 0`) they start slightly below zero, which the figure
  rings.

  The three figures are drawn by `_truncation.js` (impulse responses, Hankel
  singular values, the wording of numbers); each of the three files only holds
  its system, its controls and its texts. `tests/test_bt.mjs` checks the numbers
  on the page: the signs, dips, poles and H-infinity errors of both chains, the
  certificate, the nonnegative impulse response and the error of every embedded
  cone-balanced model, the Hankel k-positivity of the third system and the orders
  up to which its truncations are relaxation systems, and that the example of
  Section 6 of the TAC paper has the poles `(10 - j)/10` (the arXiv version
  prints `1/(10 - j)`). `_linalg.js` holds the linear algebra the figures share
  (Stein equations, balanced truncation, poles and residues, frequency responses
  and the H-infinity norm).
* `relay.js`: a discrete-time relay feedback loop with delay and dead zone that
  settles into a self-oscillation; shows the period, its sign symmetry and the
  period bounds.
* `bpfail.js`: minimum-fuel control of a diagonal system: a single input pulse,
  the basis pursuit solution, and the certificate that predicts where basis
  pursuit fails.
* `soc.js`: a second-order (Lorentz) cone that certifies external positivity: the
  state of the impulse response spirals inside the invariant cone, and leaves it
  when the real pole stops dominating.
* `contour.js`: periodic monotonicity preservation as a convex contour (Theorem 3
  of the SIAM J. Control Optim. paper on periodic monotonicity preservation): the
  polygon through `(Δg_T(t), g_T(t))` with a periodically monotone input and its
  output. `G_2` and `G_3` of the paper are PMP for every period; the oscillator
  (the site's own example, r = 0.85, θ = π/4) only for `T ≤ 7`, and the figure then
  shows an input it finds whose output has two peaks per period. `tests/test_contour.mjs`
  checks the periodic summation against a direct sum and the theorem against a
  brute-force search.
* `vbound.js`: variation bounding without variation diminishing, with the
  three-node thermal chain of the CDC 2026 paper on variation bounding in
  discrete-time Hankel operators (its matrices (8)): a past input on the left, the
  future output of the Hankel operator on the right, with their numbers of sign
  changes. A heat pulse (no sign change) gives an output with one sign change;
  inputs with at most one sign change never give more than one. Visitors can
  draw the past input. `tests/test_vbound.mjs` checks the poles, the sign pattern
  of the impulse response, the signs of all minors of order 2 and 3 on sections
  of the Hankel matrix, and the sign-change counts for 100000 random inputs.
* `mfdoom.js`: data-driven control, DeePC with and without the MFDOOM correction
  (Barak & Grussler, IFAC World Congress 2026, arXiv 2607.07082), simulated in the
  browser on the paper's DC-motor example: its plant, disturbance model (a sinusoid
  of 1 Hz) and the tuning of its Table 1. The site's own choices (60 samples of
  offline data, 20 recorded prediction errors, squared penalties, the reference,
  the disturbance's amplitude and window, and a change to 0.4 Hz in one scenario)
  are listed at the top of the file. Each step solves the KKT system of the
  quadratic program; its constant part is inverted once. `tests/test_mfdoom.mjs`
  checks the runs (identical until MFDOOM starts to correct, a lower error while
  the disturbance acts) and can write them to a file, which `tests/mfdoom_check.py`
  recomputes with an independent NumPy implementation.

To add one, create `static/js/visuals/myfigure.js` exporting `mount`, and write
`\visual{myfigure}` in a project file. Colours come from CSS variables
(`--plus` and `--minus` for the two signs), so figures follow light and dark mode.

The checks in `tests/` are not part of the build. With Node.js 18 or later:

```sh
node tests/test_bt.mjs        # the three truncation figures
node tests/test_contour.mjs   # periodic monotonicity preservation
node tests/test_vbound.mjs    # variation bounding of the thermal chain
node tests/test_mfdoom.mjs runs.json   # data-driven control; writes the runs
node tests/test_envelope.mjs  # the convex envelope figure
```

`python3 tests/pcbt_design.py` (the design of the cone-balanced models) needs
`numpy`, `scipy` and `cvxpy`; `python3 tests/mfdoom_check.py runs.json` needs `numpy`.

## Course demos

Interactive course demos have their own page, `demos/index.html`, a sub-page of
Teaching: both pages share a small sub-menu (Courses | Interactive demos), and each
course on the Teaching page links to its demos. The demos page lists them by
course, and every demo gets its own page, `demos/<slug>.html`, which shows it in a
frame below the menu (with a link to open it full screen). To add one:

1. Save the demo as one self-contained HTML file, `static/demos/<slug>.html`. For a
   claude.ai artifact, that is the artifact's HTML.
2. Add a `[[demo]]` entry to `content/demos.toml` with `slug`, `title` and
   `course` (a course number from `content/teaching.toml`), and optionally `ref`
   (where it is in the lecture notes) and `blurb` (one or two sentences).

The entries appear in the order of the file. To update a demo, replace its HTML
file. Demos from claude.ai that save a CSV through claude.ai fall back to the
clipboard elsewhere, so the copies here save the file in the browser instead
(marked "website copy" in their `exportText` function).

## Lecture films

The lecture films (short animated summaries of the lectures) have their own page,
`films/index.html`, another sub-page of Teaching (Courses | Interactive demos |
Lecture films), and each course on the Teaching page links to its films. The page
lists them by course; every film gets its own page, `films/<slug>.html`, which shows
it at 16:9 below the menu with its keys, the previous and next film of the course,
and a link to open it full screen. The page hands the keyboard to the film once it
has loaded (in `static/js/site.js`), so Space plays it at once.

Each film is one self-contained HTML file, `static/films/<slug>.html` (about 0.8 MB,
fonts included), built from the code of a Motion film on claude.ai with a player of
its own that also synthesizes the film's music. They are website copies: they do
not look for a soundtrack next to the file. To add or update a film, put its file
there and give it a `[[film]]` entry in `content/films.toml` with `slug`, `title`,
`course`, and optionally `length` and `blurb`, in the order the films should appear.

## Visit counts

Visits are counted with [GoatCounter](https://www.goatcounter.com), which sets no cookies and
keeps no personal data. Counting is switched on by the dashboard's address in `config.toml`
(`""` counts nothing):

```toml
[analytics]
goatcounter = "https://caoslab.goatcounter.com"
```

Every page then loads `static/js/stats.js`, which loads GoatCounter's `count.js`, but only on the
public address (`url`, or `cname` if set), so local builds and the hosted preview count nothing,
and only in the top window, so a demo or film shown in the frame of its page is counted once, by
that page. The build also adds the script to its copies of `static/demos/*.html` and
`static/films/*.html` (the sources stay as they are), so demos and films opened on their own
("Open full screen") count too. The dashboard shows

- page views by path: `/research.html` and `/projects/…` for the research pages,
  `/demos/<slug>.html` for a demo on its page and `/static/demos/<slug>.html` for one opened in
  full screen, and likewise `/films/<slug>.html` and `/static/films/<slug>.html` for the lecture films;
- two events per film: `films/<slug>/started`, the first time it plays in a page view, and
  `films/<slug>/finished`, when it reaches its end after at least 80 % of its running time was
  played (skipping to the end does not count).

To leave your own visits out, open the site once with `#toggle-goatcounter` at the end of the
address in each browser you use; GoatCounter confirms it with a message, and doing it again
counts your visits again. Browsers and extensions that block counting scripts are not counted,
so the numbers are lower bounds.

## Deployment on GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds the site and publishes it on
every push to `main`. One-time setting in the repository:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.

* This site lives in the repository `CAOSLab-Technion.github.io` of the GitHub
  organization `CAOSLab-Technion` and is served at https://caoslab-technion.github.io/.
* In general, a repository named `<account>.github.io` (the account being a user
  or an organization) is served at `https://<account>.github.io/`; any other name
  at `https://<account>.github.io/<repository>/`. All links are relative, so both
  work. Set `url` in `config.toml` to the final address (used for the sitemap,
  canonical links and link previews) and `repository` to the repository (the
  footer and the links to each project's LaTeX source).
* For a custom domain such as `caoslab.technion.ac.il`, set `cname` in
  `config.toml` and add the domain under Settings → Pages.
* Build warnings (unknown citation keys, missing images, ...) appear in the
  summary of each workflow run.

## Design

Interface text and headings use IBM Plex Sans (until 17 December 2026 B612, the
Airbus cockpit typeface, whose round brackets looked almost square); prose uses
Computer Modern (CMU Serif), so that text and MathJax math match. Cobalt and ochre are reserved for the two signs of a signal. Both fonts are
included under the SIL Open Font License (`static/fonts/`). Code blocks use the
fonts behind MATLAB's default code font (Menlo on macOS, Consolas on Windows,
DejaVu Sans Mono or Liberation Mono on Linux), which come with the visitor's system.

The logo (CAOSLab as a feedback loop: the O is the summing junction and the
feedback line carries a Gaussian) is inlined in the header from
`static/img/logo/header-logo.svg`, so CSS colours it for light and dark mode
(classes `lg-ink`, `lg-o`, `lg-line`, `lg-area`, `lg-minus`). The other files in
`static/img/logo/` are for slides and posters. Links in the footer and on the home
page go to the faculty and the Technion (`faculty_url` and `institution_url` in
`config.toml`).
