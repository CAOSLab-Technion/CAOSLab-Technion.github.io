// CAOSLab website: interactive figures, BibTeX panels, publication filters,
// citation previews.  A classic script (so that everything but the figures also
// works when the files are opened from disk); the figures are ES modules.
(() => {
const SCRIPT_URL = (document.currentScript && document.currentScript.src) || location.href;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- visuals
// Every <div data-visual="name"> is handled by static/js/visuals/name.js,
// which exports mount(element, {mode, opts}).  Modules load when the figure
// comes close to the viewport.
function mountVisual(el) {
  if (el.dataset.mounted) return;
  el.dataset.mounted = '1';
  const name = el.dataset.visual;
  import(new URL(`./visuals/${name}.js`, SCRIPT_URL).href)
    .then((mod) => mod.mount(el, { mode: el.dataset.mode || 'full', opts: el.dataset.opts || '', reduceMotion }))
    .catch((err) => {
      console.error(`visual "${name}" failed`, err);
      const why = location.protocol === 'file:'
        ? 'Interactive figures need the site to be served over http, for example with <code>python3 build.py --serve</code>.'
        : 'This interactive figure could not be loaded.';
      el.insertAdjacentHTML('beforeend', `<p class="visual-fallback">${why}</p>`);
    });
}

const visuals = document.querySelectorAll('[data-visual]');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { io.unobserve(e.target); mountVisual(e.target); }
    }
  }, { rootMargin: '300px 0px' });
  visuals.forEach((el) => io.observe(el));
} else {
  visuals.forEach(mountVisual);
}

// ---------------------------------------------------------------- BibTeX
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

document.addEventListener('click', async (ev) => {
  const toggle = ev.target.closest('.bib-toggle');
  if (toggle) {
    const box = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!box) return;
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    box.hidden = open;
    return;
  }
  const copy = ev.target.closest('.copy-bib');
  if (copy) {
    const code = copy.closest('.bibtex').querySelector('code');
    const ok = await copyText(code.textContent);
    const label = copy.textContent;
    copy.textContent = ok ? 'Copied' : 'Select and copy';
    if (!ok) {
      const range = document.createRange();
      range.selectNodeContents(code);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    setTimeout(() => { copy.textContent = label; }, 1600);
  }
});

// ---------------------------------------------------------------- publication filters
const search = document.getElementById('pub-search');
if (search) {
  const state = { q: '', kind: '', project: '', year: '' };
  const items = [...document.querySelectorAll('.pub-year .pub')];
  const groups = [...document.querySelectorAll('.pub-year')];
  const shown = document.getElementById('pub-shown');
  const reset = document.getElementById('pub-reset');
  const empty = document.querySelector('.pub-empty');

  const params = new URLSearchParams(location.search);
  for (const k of Object.keys(state)) if (params.get(k)) state[k] = params.get(k);
  search.value = state.q;

  function syncButtons() {
    document.querySelectorAll('.chip[data-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', String(state[b.dataset.filter] === b.dataset.value));
    });
    document.querySelectorAll('.ybar').forEach((b) => {
      b.setAttribute('aria-pressed', String(state.year === b.dataset.year));
    });
  }

  function apply() {
    const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const li of items) {
      const ok = (!state.kind || li.dataset.kind === state.kind)
        && (!state.project || li.dataset.projects.split(' ').includes(state.project))
        && (!state.year || li.dataset.year === state.year)
        && terms.every((t) => li.dataset.search.includes(t));
      li.hidden = !ok;
      if (ok) n += 1;
    }
    for (const g of groups) g.hidden = !g.querySelector('.pub:not([hidden])');
    shown.textContent = String(n);
    const active = Object.values(state).some(Boolean);
    reset.hidden = !active;
    empty.hidden = n !== 0;
    syncButtons();
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(state)) if (v) p.set(k, v);
    const qs = p.toString();
    try {
      history.replaceState(null, '', qs ? `?${qs}${location.hash}` : location.pathname + location.hash);
    } catch { /* some embedded viewers do not allow it */ }
  }

  function clearAll() {
    Object.keys(state).forEach((k) => { state[k] = ''; });
    search.value = '';
    apply();
  }

  search.addEventListener('input', () => { state.q = search.value.trim(); apply(); });
  document.querySelectorAll('.chip[data-filter]').forEach((b) => b.addEventListener('click', () => {
    state[b.dataset.filter] = b.dataset.value;
    apply();
  }));
  document.querySelectorAll('.ybar').forEach((b) => b.addEventListener('click', () => {
    state.year = state.year === b.dataset.year ? '' : b.dataset.year;
    apply();
  }));
  reset.addEventListener('click', clearAll);
  document.getElementById('pub-reset-2')?.addEventListener('click', clearAll);
  apply();

  // arriving at publications.html#key: make sure the entry is visible and marked
  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && target.hidden) { clearAll(); target.scrollIntoView(); }
  }
}

// ---------------------------------------------------------------- citation previews
const cites = document.querySelectorAll('a.cite[data-ref]');
if (cites.length) {
  const tip = document.createElement('div');
  tip.className = 'cite-tip';
  tip.setAttribute('role', 'tooltip');
  tip.id = 'cite-tip';
  tip.hidden = true;
  document.body.appendChild(tip);

  const show = (a) => {
    const ref = document.getElementById(a.dataset.ref);
    if (!ref) return;
    const title = ref.querySelector('.pub-title')?.innerHTML ?? '';
    const authors = ref.querySelector('.pub-authors')?.textContent ?? '';
    const venue = ref.querySelector('.pub-venue')?.innerHTML ?? '';
    tip.innerHTML = `<span class="t">${title.replace(/<a [^>]*>|<\/a>/g, '')}</span><span class="m">${authors}</span><span class="m">${venue}</span>`;
    tip.hidden = false;
    const r = a.getBoundingClientRect();
    const w = Math.min(416, document.documentElement.clientWidth - 24);
    tip.style.maxWidth = `${w}px`;
    let left = window.scrollX + r.left - 16;
    left = Math.max(window.scrollX + 12, Math.min(left, window.scrollX + document.documentElement.clientWidth - w - 12));
    tip.style.left = `${left}px`;
    tip.style.top = `${window.scrollY + r.bottom + 8}px`;
    a.setAttribute('aria-describedby', 'cite-tip');
  };
  const hide = (a) => { tip.hidden = true; a?.removeAttribute('aria-describedby'); };
  cites.forEach((a) => {
    a.addEventListener('mouseenter', () => show(a));
    a.addEventListener('mouseleave', () => hide(a));
    a.addEventListener('focus', () => show(a));
    a.addEventListener('blur', () => hide(a));
    a.addEventListener('click', () => {
      hide(a);
      const ref = document.getElementById(a.dataset.ref);
      if (ref) { ref.classList.add('flash'); setTimeout(() => ref.classList.remove('flash'), 1800); }
    });
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

// ---------------------------------------------------------------- lecture films
// A film's page hands the keyboard to the film once it has loaded, so that Space
// plays it at once, unless the visitor has already moved the focus elsewhere.
const filmFrame = document.querySelector('iframe.film-frame');
if (filmFrame) {
  const focusFilm = () => {
    if (document.activeElement && document.activeElement !== document.body) return;
    try { filmFrame.contentWindow.focus(); } catch { /* not allowed here */ }
  };
  filmFrame.addEventListener('load', focusFilm);
  try { if (filmFrame.contentDocument?.readyState === 'complete') focusFilm(); } catch { /* another origin */ }
}
})();
