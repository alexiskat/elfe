// elfe: progressive enhancement only. Every page works without this file
// (the filters are a plain GET form; days beyond the server's budget have no-JS links).
import { readSort, sortQuery, matchesText, compareBy, nearest, findNames, savedQuery, cutOff, railPill } from '/core.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
// Fragments come from our own server, which escapes every value it interpolates.
const parse = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

/* Anonymous click counts (Book, calendar, filter pills): a daily total per label, nothing about the visitor. */
const hit = (e, l) => { try { navigator.sendBeacon('/_hit', new URLSearchParams({ e, l })); } catch {} };
document.addEventListener('click', (e) => {
  const book = e.target.closest('.btn-book[href]');
  if (book) hit('book', book.closest('li.card')?.dataset.title ?? '');
});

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

/* Calendar: 📅 opens a menu (Google, Outlook, or the Apple/Windows app). Without JS it links to the .ics file. */
(() => {
  const ITEMS = [
    ['google', 'Google Calendar', true],
    ['outlook', 'Outlook.com', true],
    ['office', 'Outlook (work or school)', true],
    ['ics', 'Apple Calendar / Windows app', false],
  ];
  const menu = document.createElement('div');
  menu.className = 'cal-menu';
  menu.id = 'cal-menu';
  menu.hidden = true;
  for (const [kind, label, external] of ITEMS) {
    const a = document.createElement('a');
    a.dataset.kind = kind;
    a.textContent = label;
    if (external) { a.target = '_blank'; a.rel = 'noopener'; }
    menu.append(a);
  }
  // Added to the page on first open: until then its links have no href, which crawlers flag.

  let opener = null;
  const close = (focus) => {
    menu.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    if (focus) opener?.focus();
    opener = null;
  };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-cal');
    if (btn) {
      e.preventDefault();
      if (opener === btn) return close();
      close();
      opener = btn;
      if (!menu.isConnected) document.body.append(menu);
      btn.setAttribute('aria-expanded', 'true');
      btn.setAttribute('aria-controls', 'cal-menu');
      const base = btn.getAttribute('href').replace(/\.ics$/, '');
      const kinds = btn.dataset.kinds?.split(','); // lessons repeat weekly: Google and .ics only (Outlook's links can't repeat)
      for (const a of menu.children) {
        a.href = a.dataset.kind === 'ics' ? `${base}.ics` : `${base}/${a.dataset.kind}`;
        a.hidden = !!kinds && !kinds.includes(a.dataset.kind);
      }
      menu.hidden = false;
      const r = btn.getBoundingClientRect();
      const w = menu.offsetWidth;
      menu.style.top = `${r.bottom + scrollY + 6}px`;
      menu.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + scrollX}px`;
      [...menu.children].find((a) => !a.hidden).focus();
      return;
    }
    if (menu.hidden) return;
    const item = e.target.closest('.cal-menu a');
    if (item) { hit('cal', item.dataset.kind); setTimeout(close); } // let the link open first
    else if (!menu.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) close(true); });
  menu.addEventListener('focusout', (e) => { if (!menu.contains(e.relatedTarget) && e.relatedTarget !== opener) close(); });
})();

/* Sorting (column headings) and the text filter. Rows are filtered on the server; these only reorder and narrow. */
let view = readSort(location.search);
let syncSaved = () => {}; // set up with the filter form, below

function upgradeHeads(root = document) {
  for (const span of $$('.cards__head span[data-sort]', root)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sort';
    b.dataset.sort = span.dataset.sort;
    b.textContent = span.textContent;
    span.replaceWith(b);
  }
  for (const b of $$('.cards__head .sort')) {
    const on = b.dataset.sort === view.sort;
    b.setAttribute('aria-pressed', String(on));
    b.dataset.dir = on ? view.dir : '';
    b.setAttribute('aria-label', `Sort by ${b.textContent.toLowerCase()}, ${on && view.dir === 'asc' ? 'descending' : 'ascending'}`);
  }
}

function apply() {
  const cmp = compareBy(view.sort, view.dir);
  let shown = 0, total = 0;
  for (const ul of $$('#results .cards')) {
    const cards = $$('li.card', ul);
    total += cards.length;
    const sorted = cards.map((el) => ({ el, d: el.dataset })).sort((a, b) => cmp(a.d, b.d));
    const moved = sorted.some(({ el }, i) => el !== cards[i]); // moving a card drops keyboard focus from its links
    for (const { el, d } of sorted) {
      el.hidden = !matchesText(d, view.q);
      if (!el.hidden) shown++;
      if (moved) ul.append(el);
    }
    // Morning / Afternoon / Evening dividers: before the first shown row of their time of day, only in time order.
    for (const div of $$('.cards__period', ul)) {
      const first = view.sort === 'time' && $(`li.card[data-period="${div.dataset.period}"]:not([hidden])`, ul); // in the new order
      div.hidden = !first;
      if (first) ul.insertBefore(div, first);
    }
    ul.closest('.day')?.toggleAttribute('data-all-hidden', cards.every((el) => el.hidden));
  }
  const count = $('.quickfilter__count');
  if (count) count.textContent = view.q ? `${shown} of ${total} shown` : '';
}

// The server's canonical address for the view (venue pages keep /venues/{slug}), plus sort and text filter.
function writeUrl() {
  const path = $('#results')?.dataset.path ?? '/';
  const s = sortQuery(view);
  history.replaceState(null, '', s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path);
}

const qInput = $('#qf');
if (qInput) {
  $('.quickfilter').hidden = false;
  qInput.value = view.q;
  qInput.addEventListener('input', () => { view.q = qInput.value.trim(); writeUrl(); apply(); syncSaved(); });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.cards__head .sort');
  if (!b) return;
  view.dir = view.sort === b.dataset.sort && view.dir === 'asc' ? 'desc' : 'asc';
  view.sort = b.dataset.sort;
  writeUrl();
  upgradeHeads();
  apply();
});

/* Days past the server's per-request budget arrive as placeholders: load each one as its own request. */
let token = 0;
// The server's line for this view ("No team sports this weekend."), as text: it carries names from upstream.
const empty = () => {
  const d = document.createElement('div');
  d.className = 'empty';
  d.innerHTML = '<p></p><p>Try another day, a wider time, or <a href="/today">everything today</a>.</p>';
  d.firstChild.textContent = $('#results')?.dataset.empty || 'Nothing matches.';
  return d;
};

// One day after another: each can be 17 requests to Edinburgh Leisure, whose firewall blocks bursts. A newer view stops the rest.
// After a day that was blocked (403), the next requests say so, and the server asks one venue before the rest.
async function fillPending(t) {
  let blocked = false;
  for (const slot of $$('#results .day--pending')) {
    try {
      const r = await fetch(slot.dataset.src, blocked ? { headers: { 'x-blocked': '1' } } : {});
      if (!r.ok) throw new Error(String(r.status));
      blocked ||= r.headers.has('x-blocked');
      const html = await r.text();
      if (t !== token) return;
      if (!html.trim()) { slot.remove(); continue; }
      const section = parse(html);
      slot.replaceWith(section);
      upgradeHeads(section);
      apply();
    } catch {
      if (t !== token) return;
      slot.classList.remove('day--pending');
      $$('.skeleton', slot).forEach((s) => s.remove());
      slot.insertAdjacentHTML('beforeend', '<p class="banner">Couldn’t load this day. <button type="button" class="link-details" data-retry>Try again</button></p>');
    }
  }
  if (t !== token) return;
  const n = $$('#results li.card').length;
  const count = $('[data-count]');
  if (count?.textContent === '…') count.textContent = String(n);
  if (!n && !$('#results .day, #results .empty')) $('#results')?.append(empty());
  apply();
}

upgradeHeads();
apply();
fillPending(token);

/* The filter form: every change swaps in server-rendered results without a page load. */
const form = $('[data-filters]');
// Lessons on a phone: the sports scroll sideways, so bring the chosen one into view.
const sports = $('.pills--sports'), sport = sports && $('input:checked', sports)?.closest('label'); // the first ticked
if (sports && sport) sports.scrollLeft = sport.offsetLeft - sports.offsetLeft - 16;
// The docked "+N more" pill: N = sports cut off by the rail's edges; it opens the rail so all of them wrap into view.
const rail = $('[data-rail]'), more = rail && $('[data-rail-more]', rail);
if (rail && more) {
  const label = $('[data-rail-label]', more);
  rail.classList.add('rail--js');
  const count = () => {
    const open = rail.classList.contains('rail--open');
    const end = sports.scrollLeft + sports.clientWidth >= sports.scrollWidth - 1; // scrolled to the end: no fade
    rail.classList.toggle('rail--end', end);
    const pill = railPill(open, cutOff(sports.getBoundingClientRect(), $$('.chip', sports).map((c) => c.getBoundingClientRect()), end ? 0 : 8));
    more.hidden = pill.hidden;
    more.setAttribute('aria-expanded', pill.expanded);
    label.textContent = pill.label;
  };
  more.addEventListener('click', () => { rail.classList.toggle('rail--open'); count(); });
  sports.addEventListener('scroll', count, { passive: true });
  new ResizeObserver(count).observe(sports);
}
if (form) {
  const boxes = (name) => $$(`input[name="${name}"]`, form);

  // Keep the shortcut pills honest, and never leave zero days ticked (the server would show today anyway).
  // Lessons: one to three sports; at three the rest are disabled and a hint says why.
  const MAX_SPORTS = 3; // src/lessons.ts
  const syncPills = (changed) => {
    const days = boxes('days').filter((i) => i.type === 'checkbox');
    if (!days.some((i) => i.checked)) (days.find((i) => i.hasAttribute('data-today')) ?? days[0]).checked = true;
    $('[data-weekend-link]', form)?.toggleAttribute('aria-current', days.every((i) => i.checked === i.hasAttribute('data-weekend')));
    $('[data-every-day]', form)?.toggleAttribute('aria-current', days.every((i) => i.checked));
    const sports = boxes('sport');
    if (!sports.length) return;
    if (!sports.some((i) => i.checked)) (changed?.name === 'sport' ? changed : sports[0]).checked = true;
    const full = sports.filter((i) => i.checked).length >= MAX_SPORTS;
    for (const i of sports) i.disabled = full && !i.checked;
    $('[data-sport-limit]', form).hidden = !full;
  };

  async function refresh() {
    const t = ++token;
    const results = $('#results');
    results?.setAttribute('aria-busy', 'true');
    try {
      const r = await fetch(`${form.dataset.frag ?? '/_frag/results'}?${new URLSearchParams(new FormData(form))}`);
      if (!r.ok) throw new Error(String(r.status));
      const html = await r.text();
      if (t !== token) return;
      $('#results-area').replaceWith(parse(html));
    } catch {
      if (t !== token) return;
      results?.setAttribute('aria-busy', 'false');
      results?.insertAdjacentHTML('afterbegin', '<p class="banner">Couldn’t update. <button type="button" class="link-details" data-retry>Try again</button></p>');
      fillPending(t); // the days still loading for the view that stays
      return;
    }
    const res = $('#results');
    for (const k of ['time', 'venue', 'level']) { const el = $(`[data-${k}-label]`, form); if (el) el.textContent = res.dataset[`${k}Label`]; }
    // Lessons: a new sport brings its own levels (only then, so a ticked level keeps focus).
    const levels = $('#results-area template[data-levels]'), panel = $('[data-levels]', form);
    if (levels && panel && levels.dataset.sport !== panel.dataset.sport) { panel.replaceChildren(levels.content.cloneNode(true)); panel.dataset.sport = levels.dataset.sport; }
    document.title = `${$('#results-area h1').textContent} | elfe`;
    const status = $('[data-status]');
    if (status) status.textContent = res.dataset.updated;
    writeUrl();
    upgradeHeads();
    apply();
    syncSaved();
    const said = $('[data-announce]'); // outside #results-area, so screen readers hear each filter change
    const n = $('#results-area [data-count]')?.textContent;
    if (said) said.textContent = `${$('#results-area h1').textContent}. ${n === '…' ? 'Loading.' : n ? `${n} ${form.dataset.noun ?? 'sessions'}.` : ''}`;
    fillPending(t);
  }

  let timer;
  const schedule = (changed) => { syncPills(changed); clearTimeout(timer); timer = setTimeout(refresh, 150); };

  form.addEventListener('change', (e) => {
    const t = e.target;
    if (t.type === 'search') return; // the text filter and Find a venue narrow in place (input event), never refetch
    if (t.type === 'checkbox' && t.checked && ['days', 'what', 'who'].includes(t.name)) hit('filter', `${t.name}:${t.value}`);
    schedule(t);
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); refresh(); });
  form.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-weekend-link]')) {
      e.preventDefault();
      hit('filter', 'weekend');
      for (const i of boxes('days')) if (i.type === 'checkbox') i.checked = i.hasAttribute('data-weekend');
      schedule();
    } else if (t.closest('[data-every-day]')) {
      e.preventDefault();
      for (const i of boxes('days')) i.checked = true;
      schedule();
    } else if (t.closest('[data-preset]')) {
      const preset = t.closest('[data-preset]').dataset.preset;
      hit('filter', `time:${preset}`);
      const [from, to] = { morning: ['', '12'], afternoon: ['12', '17'], evening: ['17', ''] }[preset];
      form.elements.from.value = from;
      form.elements.to.value = to;
      schedule();
    }
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) refresh(); });

  // Dropdowns close on a click outside or Escape.
  document.addEventListener('click', (e) => {
    for (const d of $$('details.dropdown[open]')) if (!d.contains(e.target)) d.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const d = $('details.dropdown[open]');
    if (d) { d.open = false; $('summary', d).focus(); }
  });

  // Find a venue: narrows the list in place. Ticked venues stay ticked while hidden; the button still counts them.
  const find = $('[data-venue-find]', form);
  const picked = document.createElement('p'); // heads the ticked venues, moved to the top each time the list opens
  picked.className = 'venue-area';
  picked.textContent = 'Selected';
  let order = []; // the list without them moved
  if (find) {
    const input = $('input', find), list = $('.venue-options', find.parentElement), panel = find.closest('details');
    order = [...list.children];
    const selectedFirst = () => { // only on opening: ticking a venue mustn't move it from under the finger
      picked.remove();
      list.append(...order);
      const top = $$('label', list).filter((l) => $('input', l).checked);
      for (const l of $$('label', list)) l.classList.toggle('is-picked', top.includes(l));
      if (top.length) list.prepend(picked, ...top);
    };
    const narrow = () => {
      const labels = $$('label', list), q = input.value.trim();
      const { shown, close } = findNames(labels.map((l) => $('span', l).textContent), q);
      labels.forEach((l, i) => { l.hidden = !shown[i]; });
      // an area's heading goes when nothing under it shows; Near me sorts by distance, so then they all do
      let head = null;
      for (const el of list.children) {
        if (el.matches('.venue-area')) { head = el; head.hidden = true; } else if (head && !el.hidden && (head === picked || !('sorted' in list.dataset))) head.hidden = false;
      }
      const n = shown.filter(Boolean).length;
      $('.venue-find__status', find).textContent = !q ? '' : !n ? `No venue like “${q}”` : close ? `Closest to “${q}”` : `${n} ${n === 1 ? 'venue' : 'venues'}`;
      list.scrollTop = 0;
    };
    find.hidden = false;
    input.addEventListener('input', narrow);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // never submits the form; ticks the venue when only one is left
      const left = $$('label:not([hidden]) input', list);
      if (input.value.trim() && left.length === 1 && !left[0].checked) left[0].click();
    });
    panel.addEventListener('toggle', () => {
      if (panel.open) selectedFirst();
      else input.value = '';
      narrow();
    });
  }

  // Near me: order venues by distance, show km, and pick the closest. The location is never stored or sent.
  const near = $('[data-near-me]', form);
  if (near && navigator.geolocation) {
    near.hidden = false;
    const km = (a, b) => {
      const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
      return Math.hypot(x, y) * 6371;
    };
    near.addEventListener('click', () => {
      hit('filter', 'near-me');
      near.setAttribute('aria-busy', 'true');
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          near.removeAttribute('aria-busy');
          const me = { lat: coords.latitude, lng: coords.longitude };
          // a lessons centre without a position goes last, with no distance
          const rows = boxes('venue').map((i) => ({ i, label: i.closest('label'), only: i.dataset.only, d: i.dataset.lat ? km(me, { lat: +i.dataset.lat, lng: +i.dataset.lng }) : Infinity }));
          picked.remove();
          for (const h of $$('.venue-area', form)) h.hidden = true; // sorted by distance now, not by area
          near.parentElement.querySelector('.venue-options').dataset.sorted = '';
          const typed = $('[data-venue-find] input', form); // show every venue again: the closest may be one the search hid
          typed.value = '';
          typed.dispatchEvent(new Event('input'));
          rows.sort((a, b) => a.d - b.d).forEach(({ i, label, d }) => {
            let tag = $('.km', label);
            if (!tag) { tag = document.createElement('span'); tag.className = 'km'; label.append(tag); }
            tag.textContent = d < Infinity ? `${d.toFixed(1)} km` : '';
            label.classList.remove('is-picked');
            label.parentElement.append(label);
            i.checked = false;
          });
          order = rows.map((r) => r.label);
          nearest(rows, boxes('what').filter((b) => b.checked).map((b) => b.value)).i.checked = true;
          schedule();
        },
        () => { near.removeAttribute('aria-busy'); near.textContent = 'Location blocked'; },
        { timeout: 8000, maximumAge: 600000 },
      );
    });
  }
}

/* Save filters: activity, kids, time, venues and the text filter, kept on this device (localStorage, no cookie).
   The day is never saved. The boot script in layout.ts opens the front page with them on the next visit. Reset forgets them
   and reloads the page with its usual filters.
   /lessons saves sports, levels, time, venues and Has spaces under its own key (the form's data-saved-key). */
(() => {
  const box = $('[data-saved]');
  if (!form || !box) return;
  const KEY = form.dataset.savedKey ?? 'elfe.saved'; // each page saves its own (lessons: elfe.saved.lessons)
  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  try { localStorage.setItem(KEY + '.test', '1'); localStorage.removeItem(KEY + '.test'); } catch { return; } // private mode, storage off: no button
  const save = $('[data-save]', box), label = $('[data-save-label]', box), forget = $('[data-forget]', box);
  const current = () => savedQuery([...new FormData(form)], view.q, form.dataset.savedAlways);
  const say = (text) => { const s = $('[data-announce]'); if (s) s.textContent = text; };
  syncSaved = () => {
    const saved = read();
    const state = !saved ? 'none' : saved === current() ? 'saved' : 'changed';
    box.dataset.state = state;
    label.textContent = { none: 'Save view', saved: 'View saved', changed: 'Save this view' }[state];
    forget.hidden = state === 'none';
  };
  save.addEventListener('click', () => {
    try { localStorage.setItem(KEY, current()); } catch { return; }
    hit('filter', 'save');
    syncSaved();
    say('View saved. elfe will open with these filters next time, starting at today.');
  });
  // Reset: forget the saved view and go back to the page's usual filters (venues, time and the rest cleared too)
  forget.addEventListener('click', () => {
    try { localStorage.removeItem(KEY); } catch {}
    hit('filter', 'reset-saved');
    location.assign(form.getAttribute('action'));
  });
  box.hidden = false;
  syncSaved();
})();
