// elfe: progressive enhancement only. Every page works without this file.
import { parseState, toQuery, matches, compareBy, PRESETS } from '/core.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* Theme: dark by default; the choice is remembered. */
(() => {
  const root = document.documentElement;
  const meta = $('meta[name="theme-color"]');
  const btn = $('.theme-toggle');
  if (!btn) return;
  const sync = () => {
    const light = root.dataset.theme === 'light';
    btn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    if (meta) meta.content = light ? '#F0F9FF' : '#0B1220';
  };
  btn.hidden = false;
  sync();
  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('elfe.theme', root.dataset.theme); } catch {}
    sync();
  });
})();

/* Venue picker: go as soon as a venue is picked; Near me orders venues by distance and picks the closest. */
(() => {
  const form = $('form.venue-pick');
  if (!form) return;
  const select = form.elements.venue;
  select.addEventListener('change', () => form.submit());
  const near = $('[data-near-me]', form);
  if (!near || !navigator.geolocation) return;
  near.hidden = false;
  const km = (a, b) => {
    const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
    return Math.hypot(x, y) * 6371;
  };
  near.addEventListener('click', () => {
    near.setAttribute('aria-busy', 'true');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const me = { lat: coords.latitude, lng: coords.longitude };
        const opts = [...select.options].filter((o) => o.value);
        for (const o of opts) {
          o.dataset.km = km(me, { lat: +o.dataset.lat, lng: +o.dataset.lng }).toFixed(1);
          o.textContent = `${o.textContent.replace(/ · [\d.]+ km$/, '')} · ${o.dataset.km} km`;
        }
        opts.sort((a, b) => a.dataset.km - b.dataset.km).forEach((o) => select.append(o));
        select.value = opts[0].value;
        form.submit();
      },
      () => { near.removeAttribute('aria-busy'); near.textContent = 'Location blocked'; },
      { timeout: 8000, maximumAge: 600000 },
    );
  });
})();

/* Results: sort by header, quick text filter, and (on /find) the More filters panel. */
const form = $('[data-find-form]');
const results = $('#results');
const quick = $('.quickfilter');
const qInput = $('#qf');
let state = parseState(location.search);

const SORT_LABEL = { time: 'time', title: 'activity', venue: 'venue', room: 'room', spaces: 'spaces' };

function upgradeHeads(root = document) {
  for (const span of $$('.cards__head span[data-sort]', root)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sort';
    b.dataset.sort = span.dataset.sort;
    b.textContent = span.textContent;
    span.replaceWith(b);
  }
  syncHeads();
}

function syncHeads() {
  for (const b of $$('.cards__head .sort')) {
    const on = b.dataset.sort === state.sort;
    b.setAttribute('aria-pressed', String(on));
    b.dataset.dir = on ? state.dir : '';
    const next = on && state.dir === 'asc' ? 'descending' : 'ascending';
    b.setAttribute('aria-label', `Sort by ${SORT_LABEL[b.dataset.sort]}, ${next}`);
  }
}

function writeUrl() {
  const q = toQuery(state);
  history.replaceState(null, '', location.pathname + (q ? `?${q}` : ''));
}

/** Show/hide and re-order rows inside each day; update counts and empty notes. */
function apply() {
  const cmp = compareBy(state.sort, state.dir);
  const base = { ...state, q: '' }; // "of N" counts rows that pass everything except the text box
  let shown = 0, total = 0;
  for (const ul of $$('.cards')) {
    if (ul.closest('.day')?.hidden) continue; // unticked day on /find
    const cards = $$('li.card', ul);
    cards
      .map((el) => ({ el, d: el.dataset }))
      .sort((a, b) => cmp(a.d, b.d))
      .forEach(({ el, d }) => {
        const ok = matches(d, state);
        if (matches(d, base)) total++;
        el.hidden = !ok;
        if (ok) shown++;
        ul.append(el);
      });
    ul.closest('.day')?.toggleAttribute('data-all-hidden', !cards.some((el) => !el.hidden));
  }
  const count = $('.quickfilter__count');
  if (count) count.textContent = state.q ? `${shown} of ${total} shown` : '';
  if (form) {
    const btn = $('.find-count', form);
    btn.textContent = `Show ${shown} session${shown === 1 ? '' : 's'}`;
    let note = $('.find-empty', results);
    if (!shown && !results.getAttribute('aria-busy').includes('true')) {
      if (!note) {
        note = document.createElement('div');
        note.className = 'empty find-empty';
        note.innerHTML = '<p>Nothing matches. Even the lifeguards are bored.</p><p>Try another day, a wider time, or fewer filters.</p>';
        results.prepend(note);
      }
    } else note?.remove();
  }
}

if (quick && qInput) {
  quick.hidden = false;
  qInput.value = state.q;
  qInput.addEventListener('input', () => { state.q = qInput.value.trim(); writeUrl(); apply(); });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('.cards__head .sort');
  if (!b) return;
  const key = b.dataset.sort;
  state.dir = state.sort === key && state.dir === 'asc' ? 'desc' : 'asc';
  state.sort = key;
  writeUrl();
  syncHeads();
  apply();
});

upgradeHeads();
apply();

/* /find: build state from the form, fetch the chosen days as server-rendered rows, filter in place. */
if (form && results) {
  const loaded = new Map(); // date -> Promise<void>

  const readForm = () => {
    const fd = new FormData(form);
    const num = (v) => (v === '' || v == null ? null : +v);
    Object.assign(state, {
      days: fd.getAll('days'),
      what: fd.getAll('what'),
      who: fd.get('who') === 'kids' ? 'kids' : 'everyone',
      from: num(fd.get('from')),
      to: num(fd.get('to')),
      v: fd.getAll('v'),
    });
    const n = state.v.length;
    $('[data-venue-summary]', form).textContent = n ? `${n} venue${n === 1 ? '' : 's'}` : 'All venues';
  };

  const placeholder = (date) => {
    const s = document.createElement('section');
    s.className = 'day day--loading';
    s.dataset.date = date;
    s.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    return s;
  };

  const insertInOrder = (section) => {
    const after = $$('section.day', results).find((s) => s.dataset.date > section.dataset.date);
    results.insertBefore(section, after ?? null);
  };

  function loadDay(date) {
    if (loaded.has(date)) return loaded.get(date);
    const slot = placeholder(date);
    insertInOrder(slot);
    const p = fetch(`/_frag/day/${date}`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((html) => {
        const t = document.createElement('template');
        t.innerHTML = html.trim();
        const section = t.content.firstElementChild;
        slot.replaceWith(section);
        upgradeHeads(section);
      })
      .catch(() => {
        slot.className = 'day';
        slot.innerHTML = '<p class="banner">Couldn’t load this day. <button type="button" class="link-details" data-retry>Try again</button></p>';
        loaded.delete(date);
      });
    loaded.set(date, p);
    return p;
  }

  async function update() {
    readForm();
    writeUrl();
    const want = new Set($$('input[name="days"]:checked', form).map((i) => i.dataset.date));
    for (const s of $$('section.day', results)) s.hidden = !want.has(s.dataset.date);
    const pending = [...want].map(loadDay);
    results.setAttribute('aria-busy', 'true');
    apply();
    await Promise.all(pending);
    for (const s of $$('section.day', results)) s.hidden = !want.has(s.dataset.date);
    results.setAttribute('aria-busy', 'false');
    apply();
  }

  form.addEventListener('change', update);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    results.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });
  form.addEventListener('click', (e) => {
    const p = e.target.closest('[data-preset]');
    if (!p) return;
    const { from, to } = PRESETS[p.dataset.preset];
    form.elements.from.value = from ?? '';
    form.elements.to.value = to ?? '';
    update();
  });
  results.addEventListener('click', (e) => {
    const r = e.target.closest('[data-retry]');
    if (r) { r.closest('section.day').remove(); update(); }
  });
  update();
}
