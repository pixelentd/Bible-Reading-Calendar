/* Daily Bible Reading — app logic (no frameworks, works offline). */
'use strict';

const STORE_KEY = 'bibleCalendar.v1';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ALL_DONE = 15; // four readings, one bit each
const FONT_MIN = 0.85, FONT_MAX = 1.7;

let PLAN = null;   // { "MM-DD": [ {slot, label, p:[{b, s:[[chapter, from, to]]}]} x4 ] }
let BOOKS = null;  // [ {name, chapters} ]
const bookCache = new Map();
let installPrompt = null;
let lastRenderedDay = null;

/* ---------------- State ---------------- */

const S = loadState();

function defaults() {
  return { startDate: null, done: {}, fontScale: 1, theme: 'light', reminderTime: '07:00', bookmarks: [] };
}
function loadState() {
  try {
    return Object.assign(defaults(), JSON.parse(localStorage.getItem(STORE_KEY) || '{}'));
  } catch (e) {
    return defaults();
  }
}
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(S));
}

/* Ask the browser to keep this app's data permanently, so Chrome never clears
   progress on its own when the phone is low on space. Chrome grants this without
   a prompt for installed apps and sites the person uses often. */
let storageKept = false;
async function keepStorage() {
  try {
    if (storageKept || !navigator.storage || !navigator.storage.persist) return storageKept;
    storageKept = await navigator.storage.persisted() || await navigator.storage.persist();
  } catch (e) { /* not supported */ }
  return storageKept;
}

/* ---------------- Dates ---------------- */

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const todayIso = () => iso(new Date());
const isValidIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parseIso(s)) === s;

function fmtDate(s, opts) {
  return parseIso(s).toLocaleDateString('en-US', opts);
}
const fmtLong = s => fmtDate(s, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const fmtShort = s => fmtDate(s, { weekday: 'short', month: 'short', day: 'numeric' });

/** Position in the 365-day plan (Feb 29 has no readings). */
function planDayNumber(s) {
  const d = parseIso(s);
  const jan1 = new Date(d.getFullYear(), 0, 1);
  let n = Math.round((d - jan1) / 86400000) + 1;
  const leap = new Date(d.getFullYear(), 1, 29).getMonth() === 1;
  if (leap && d.getMonth() > 1) n -= 1;
  return n;
}

/* ---------------- Plan + progress ---------------- */

const readingsFor = s => PLAN[s.slice(5)] || null;
const maskOf = s => S.done[s] || 0;
const isRead = (s, i) => (maskOf(s) & (1 << i)) !== 0;
const countRead = s => [0, 1, 2, 3].filter(i => isRead(s, i)).length;

function setRead(s, i, value) {
  let m = maskOf(s);
  m = value ? (m | (1 << i)) : (m & ~(1 << i));
  if (m) S.done[s] = m; else delete S.done[s];
  save();
  if (value && !storageKept) keepStorage();
  updateBadge();
}

/** Days from the start date up to yesterday that still have unread readings. */
function missedDays() {
  if (!S.startDate) return [];
  const out = [];
  const today = todayIso();
  for (let d = parseIso(S.startDate); iso(d) < today; d = addDays(d, 1)) {
    const s = iso(d);
    if (readingsFor(s) && maskOf(s) !== ALL_DONE) out.push(s);
  }
  return out;
}

/** Consecutive fully-read days ending today (or yesterday, if today isn't finished yet). */
function streak() {
  let d = new Date();
  if (maskOf(iso(d)) !== ALL_DONE) d = addDays(d, -1);
  let n = 0;
  for (let guard = 0; guard < 3700; guard++, d = addDays(d, -1)) {
    const s = iso(d);
    if (S.startDate && s < S.startDate) break;
    if (!readingsFor(s)) continue;          // leap day: doesn't break the streak
    if (maskOf(s) !== ALL_DONE) break;
    n++;
  }
  return n;
}

/* ---------------- Bible text ---------------- */

async function loadBook(b) {
  if (!bookCache.has(b)) {
    const p = fetch(`data/kjv/${pad(b)}.json`).then(r => {
      if (!r.ok) throw new Error('Could not load text');
      return r.json();
    });
    bookCache.set(b, p);
    p.catch(() => bookCache.delete(b));
  }
  return bookCache.get(b);
}

/* ---------------- Helpers ---------------- */

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $main = () => document.getElementById('main');
// Keep "4–7" together on one line.
const refHtml = label => esc(label).replace(/\u2013/g, '\u2060\u2013\u2060');

const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const PREV_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const NEXT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const SEARCH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20"/></svg>';

let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function applyPrefs() {
  // Scripture text follows the setting fully; buttons and labels grow more gently so layouts hold.
  document.documentElement.style.setProperty('--scale', S.fontScale);
  document.documentElement.style.setProperty('--ui-scale', (1 + (S.fontScale - 1) * 0.4).toFixed(3));
  document.body.classList.remove('theme-light', 'theme-sepia', 'theme-dark');
  document.body.classList.add('theme-' + S.theme);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = S.theme === 'dark' ? '#15120F' : S.theme === 'sepia' ? '#F1E6CF' : '#7B4B2A';
}

function updateBadge() {
  const b = document.getElementById('catchup-badge');
  if (!b || !PLAN) return;
  const n = missedDays().length;
  b.hidden = n === 0;
  b.textContent = n > 99 ? '99+' : String(n);
}

function setActiveTab(name) {
  document.querySelectorAll('.tabbar a').forEach(a => {
    const on = a.dataset.tab === name;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

/* ---------------- Views ---------------- */

function viewDay(s) {
  const today = todayIso();
  const isToday = s === today;
  const readings = readingsFor(s);
  const prev = iso(addDays(parseIso(s), -1));
  const next = iso(addDays(parseIso(s), 1));
  const d = parseIso(s);
  const label = isToday ? 'Today' : s === iso(addDays(new Date(), -1)) ? 'Yesterday'
    : s === iso(addDays(new Date(), 1)) ? 'Tomorrow' : fmtDate(s, { weekday: 'long' });
  const sub = readings ? `${d.getFullYear()} · Day ${planDayNumber(s)} of 365` : `${d.getFullYear()} · Leap day`;

  let html = `
    <div class="top-bar">
      <span class="app-name">Daily Bible Reading</span>
      <a class="icon-btn" href="#/search" aria-label="Search the Bible">${SEARCH_SVG}</a>
    </div>
    <header class="day-head">
      <a class="icon-btn" href="#/day/${prev}" aria-label="Previous day">${PREV_SVG}</a>
      <div class="day-title">
        <div class="eyebrow">${esc(label)}</div>
        <h1>${esc(fmtDate(s, { month: 'long', day: 'numeric' }))}</h1>
        <div class="sub">${esc(sub)}</div>
      </div>
      <a class="icon-btn" href="#/day/${next}" aria-label="Next day">${NEXT_SVG}</a>
    </header>`;

  if (!S.startDate) {
    const nextJan1 = `${new Date().getFullYear() + 1}-01-01`;
    const offerJan1 = new Date().getMonth() === 11;
    html += `
      <section class="card">
        <h2>Welcome!</h2>
        <p>Each day has four readings from the King James Bible: Old Testament, Psalms, Proverbs and New Testament. When would you like to start keeping track?</p>
        <div class="btn-row">
          <button class="btn primary" data-action="start" data-date="${today}">Start today</button>
          ${offerJan1 ? `<button class="btn" data-action="start" data-date="${nextJan1}">Start January 1, ${nextJan1.slice(0, 4)}</button>` : ''}
        </div>
      </section>`;
  } else if (S.startDate > today && isToday) {
    html += `<div class="banner info"><i class="dot"></i><span>Your plan begins ${esc(fmtLong(S.startDate))}. You can read ahead any time.</span></div>`;
  }

  if (isToday) {
    const missed = missedDays().length;
    if (missed) {
      html += `<a class="banner" href="#/catchup"><i class="dot"></i><span>${missed} ${missed === 1 ? 'day' : 'days'} to catch up</span>${NEXT_SVG.replace('<svg', '<svg width="20" height="20" style="fill:none;stroke:currentColor;stroke-width:2.4"')}</a>`;
    }
  }

  if (!readings) {
    html += `
      <section class="card">
        <h2>Leap day</h2>
        <p>There are no new readings for February 29. It's a good day to catch up or reread a favorite passage.</p>
        <a class="btn primary wide" href="#/catchup">See days to catch up</a>
      </section>`;
    return html;
  }

  const n = countRead(s);
  html += `
    <section class="progress" aria-label="Progress for this day">
      <div class="bar"><span style="width:${n * 25}%"></span></div>
      <p>${n === 4 ? 'All four readings done. Well done!' : `${n} of 4 readings done`}</p>
    </section>
    <ol class="readings">`;
  readings.forEach((r, i) => {
    const done = isRead(s, i);
    html += `
      <li class="reading${done ? ' done' : ''}">
        <button class="check" data-action="toggle" data-date="${s}" data-slot="${i}"
          aria-pressed="${done}" aria-label="${esc(r.label)}: ${done ? 'read (tap to undo)' : 'mark as read'}"><i>${CHECK_SVG}</i></button>
        <a class="reading-body" href="#/read/${s}/${i}">
          <span class="txt"><span class="eyebrow">${esc(r.slot)}</span><span class="ref">${refHtml(r.label)}</span></span>
          <span class="open" aria-hidden="true">${NEXT_SVG}</span>
        </a>
      </li>`;
  });
  html += '</ol>';

  if (n < 4) html += `<button class="btn wide" data-action="all" data-date="${s}">Mark all four as read</button>`;
  if (!isToday) html += `<p class="foot-note"><a class="btn ghost" href="#/">Back to today</a></p>`;
  if (isToday && S.startDate && S.startDate <= today) {
    const st = streak();
    if (st > 1) html += `<p class="foot-note">You've read <strong>${st} days</strong> in a row.</p>`;
  }
  return html;
}

function viewReader(s, i) {
  const readings = readingsFor(s);
  if (!readings || !readings[i]) return viewDay(s);
  const r = readings[i];
  const done = isRead(s, i);
  return `
    <div class="reader-bar">
      <a class="icon-btn" href="#/day/${s}" aria-label="Back to ${esc(fmtShort(s))}">${PREV_SVG}</a>
      <div class="rt"><div class="eyebrow">${esc(r.slot)}</div><div>${refHtml(r.label)}</div></div>
      <button class="icon-btn" data-action="font" data-step="-1" aria-label="Smaller text">A−</button>
      <button class="icon-btn" data-action="font" data-step="1" aria-label="Larger text">A+</button>
    </div>
    <article class="scripture" id="scripture" aria-busy="true"><p class="loading" style="margin-top:20vh">Loading…</p></article>
    <div class="reader-foot">
      <button class="btn ${done ? 'success' : 'primary'} wide" data-action="read-done" data-date="${s}" data-slot="${i}">
        ${done ? '✓ Read — tap to undo' : '✓ Mark as read'}
      </button>
      ${nextLink(s, i)}
    </div>`;
}

function nextLink(s, i) {
  const readings = readingsFor(s);
  for (let k = 1; k <= 3; k++) {
    const j = (i + k) % 4;
    if (!isRead(s, j)) return `<a class="btn ghost wide" href="#/read/${s}/${j}">Next: ${esc(readings[j].label)} ›</a>`;
  }
  return `<a class="btn ghost wide" href="#/day/${s}">Back to ${s === todayIso() ? 'today' : esc(fmtShort(s))}</a>`;
}

async function fillScripture(s, i) {
  const el = document.getElementById('scripture');
  const r = readingsFor(s)[i];
  try {
    let html = '';
    for (const p of r.p) {
      const book = BOOKS[p.b];
      const text = await loadBook(p.b);
      for (const [c, from, to] of p.s) {
        const verses = text[c - 1];
        let title;
        if (book.chapters === 1) title = book.name;
        else title = `${book.name === 'Psalms' ? 'Psalm' : book.name} ${c}`;
        html += `<h2>${esc(title)}</h2>`;
        if (from !== 1 || to !== verses.length) html += `<p class="range">Verses ${from}–${to}</p>`;
        for (let v = from; v <= to; v++) {
          html += verseHtml(p.b, c, v, verses[v - 1]);
        }
      }
    }
    if (!document.body.contains(el)) return;
    el.innerHTML = html;
    el.removeAttribute('aria-busy');
  } catch (e) {
    if (document.body.contains(el)) {
      el.innerHTML = `<div class="empty"><h2>Couldn't load the text</h2><p>Check your internet connection and try again. Once loaded, the Bible is saved on this phone for offline reading.</p></div>`;
    }
  }
}

function viewCalendar(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const today = todayIso();
  const prev = new Date(y, m - 2, 1), next = new Date(y, m, 1);
  const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

  let html = `
    <header class="month-head">
      <a class="icon-btn" href="#/calendar/${ymOf(prev)}" aria-label="Previous month">${PREV_SVG}</a>
      <h1>${MONTHS[m - 1]} ${y}</h1>
      <a class="icon-btn" href="#/calendar/${ymOf(next)}" aria-label="Next month">${NEXT_SVG}</a>
    </header>
    <div class="cal" role="grid">`;
  WEEKDAYS.forEach(w => { html += `<div class="wd" role="columnheader">${w}</div>`; });
  for (let k = 0; k < first.getDay(); k++) html += '<div></div>';

  let complete = 0, counted = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const s = `${y}-${pad(m)}-${pad(day)}`;
    const mask = maskOf(s);
    const hasPlan = !!readingsFor(s);
    const cls = ['cell'];
    let status = '';
    if (hasPlan && mask === ALL_DONE) { cls.push('complete'); status = 'all read'; }
    else if (s > today) { cls.push('future'); }
    else if (S.startDate && s < S.startDate) { cls.push('before'); if (mask) { cls.push('partial'); status = `${countRead(s)} of 4 read`; } }
    else if (!hasPlan) { cls.push('before'); status = 'leap day'; }
    else if (mask) { cls.push('partial'); status = `${countRead(s)} of 4 read`; }
    else if (s < today && S.startDate) { cls.push('missed'); status = 'not read yet'; }
    if (s === today) cls.push('today');
    if (hasPlan && S.startDate && s >= S.startDate && s <= today) { counted++; if (mask === ALL_DONE) complete++; }
    html += `<a class="${cls.join(' ')}" href="#/day/${s}" aria-label="${esc(fmtLong(s))}${status ? ', ' + status : ''}">${day}<i class="mark"></i></a>`;
  }
  html += '</div>';
  html += `
    <div class="legend">
      <span><i style="background:var(--done)"></i>All read</span>
      <span><i style="background:var(--partial)"></i>Partly read</span>
      <span><i style="background:var(--missed)"></i>Not read yet</span>
    </div>`;
  if (counted) html += `<p class="foot-note"><strong>${complete} of ${counted}</strong> days complete so far this month</p>`;
  if (ym !== today.slice(0, 7)) html += `<p class="foot-note"><a class="btn ghost" href="#/calendar">This month</a></p>`;
  return html;
}

function viewCatchup() {
  const missed = missedDays();
  if (!S.startDate) {
    return `<h1 class="page-title">Catch Up</h1>
      <div class="empty"><div class="big">📖</div><h2>Pick a start date first</h2><p>Choose when you started on the Today screen, and any days you miss will show up here.</p>
      <p style="margin-top:1rem"><a class="btn primary" href="#/">Go to Today</a></p></div>`;
  }
  if (!missed.length) {
    return `<h1 class="page-title">Catch Up</h1>
      <div class="empty"><div class="big">✓</div><h2>You're all caught up!</h2>
      <p>“Thy word is a lamp unto my feet, and a light unto my path.” (Psalm 119:105)</p></div>`;
  }
  let html = `<h1 class="page-title">Catch Up</h1>
    <p class="page-sub">${missed.length} ${missed.length === 1 ? 'day has' : 'days have'} readings left. Tap a day to read it. A good rhythm is one extra day alongside today's readings.</p>
    <div class="list">`;
  missed.forEach(s => {
    const readings = readingsFor(s);
    const left = readings.filter((r, i) => !isRead(s, i));
    html += `<a class="row" href="#/day/${s}">
      <span class="txt"><strong>${esc(fmtShort(s))}</strong>
      <small>${left.length === 4 ? 'All 4 readings' : `${left.length} of 4 left`} · ${esc(left.map(r => r.label).join(', '))}</small></span>
      <span class="chev">›</span></a>`;
  });
  return html + '</div>';
}

function viewSettings() {
  const pct = Math.round(S.fontScale * 100);
  const seg = (val, label) => `<button data-action="theme" data-value="${val}" aria-pressed="${S.theme === val}">${label}</button>`;
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  return `
    <h1 class="page-title">Settings</h1>

    <section class="card setting">
      <h2>Text size</h2>
      <div class="size-row">
        <span class="a-small" aria-hidden="true">A</span>
        <input type="range" id="font-range" min="${FONT_MIN}" max="${FONT_MAX}" step="0.05" value="${S.fontScale}" aria-label="Text size">
        <span class="a-big" aria-hidden="true">A</span>
      </div>
      <div class="preview">In the beginning God created the heaven and the earth.</div>
      <p class="fine" id="font-pct" style="margin-top:.6rem">${pct}%</p>
    </section>

    <section class="card setting">
      <h2>Colors</h2>
      <div class="seg" role="group" aria-label="Color theme">${seg('light', 'Light')}${seg('sepia', 'Sepia')}${seg('dark', 'Dark')}</div>
    </section>

    <section class="card setting">
      <h2>Daily reminder</h2>
      <p>Adds a repeating daily event to your phone's calendar, so you get a notification each day. The event has a link back to this app.</p>
      <div class="field">
        <label for="rem-time">Remind me at</label>
        <input type="time" id="rem-time" value="${esc(S.reminderTime)}">
      </div>
      <div class="btn-row">
        <button class="btn primary" data-action="gcal">Add to Google Calendar</button>
        <button class="btn" data-action="ics">Other calendar app</button>
      </div>
      <p class="fine" style="margin-top:.8rem">In Google Calendar, check that the event has a notification set to “At time of event”, then tap Save.</p>
    </section>

    <section class="card setting">
      <h2>Start date</h2>
      <p>Days you miss after this date show up under Catch Up.</p>
      <div class="field">
        <label for="start-date">Tracking since</label>
        <input type="date" id="start-date" value="${esc(S.startDate || '')}">
      </div>
    </section>

    <section class="card setting">
      <h2>Back up progress</h2>
      <p>Your checkmarks and bookmarks are saved on this phone. Save a backup file to keep them safe, or to move them to a new phone.</p>
      <div class="btn-row">
        <button class="btn" data-action="backup">Save backup</button>
        <button class="btn" data-action="restore">Restore backup</button>
      </div>
      <input type="file" id="restore-file" accept="application/json,.json" hidden>
      <p class="fine" id="storage-status" style="margin:.8rem 0 0"></p>
    </section>

    ${standalone ? '' : `
    <section class="card setting">
      <h2>Install on this phone</h2>
      <p>${installPrompt ? 'Add the app to your home screen so it opens like any other app, even offline.'
        : 'In Chrome, tap the ⋮ menu, then “Add to Home screen” or “Install app”.'}</p>
      ${installPrompt ? '<button class="btn primary wide" data-action="install">Install app</button>' : ''}
    </section>`}

    <p class="foot-note fine">Scripture: King James Version (public domain).<br>Reading plan from the daily wall calendar.</p>`;
}

/* ---------------- Router ---------------- */

function route() {
  closeVerseSheet();
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  const today = todayIso();
  document.body.classList.remove('in-reader');

  if (parts[0] === 'read' && isValidIso(parts[1] || '') && /^[0-3]$/.test(parts[2] || '')) {
    document.body.classList.add('in-reader');
    setActiveTab(null);
    $main().innerHTML = viewReader(parts[1], +parts[2]);
    window.scrollTo(0, 0);
    if (readingsFor(parts[1])) fillScripture(parts[1], +parts[2]);
    return;
  }
  if (routeBible(parts)) return;
  if (parts[0] === 'calendar') {
    setActiveTab('calendar');
    const ym = /^\d{4}-\d{2}$/.test(parts[1] || '') ? parts[1] : today.slice(0, 7);
    $main().innerHTML = viewCalendar(ym);
    return;
  }
  if (parts[0] === 'catchup') { setActiveTab('catchup'); $main().innerHTML = viewCatchup(); return; }
  if (parts[0] === 'settings') { setActiveTab('settings'); $main().innerHTML = viewSettings(); bindSettings(); return; }

  const s = parts[0] === 'day' && isValidIso(parts[1] || '') ? parts[1] : today;
  setActiveTab(s === today ? 'today' : 'calendar');
  $main().innerHTML = viewDay(s);
  lastRenderedDay = today;
}

function rerender() {
  const y = window.scrollY;
  route();
  if (!document.body.classList.contains('in-reader')) window.scrollTo(0, y);
}

/* ---------------- Actions ---------------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const s = el.dataset.date;
  const i = el.dataset.slot !== undefined ? +el.dataset.slot : null;

  if (a === 'toggle') {
    const now = !isRead(s, i);
    setRead(s, i, now);
    rerender();
    if (now && maskOf(s) === ALL_DONE) toast('All four readings done. Well done!');
  } else if (a === 'all') {
    [0, 1, 2, 3].forEach(k => setRead(s, k, true));
    rerender();
    toast('Marked all four as read');
  } else if (a === 'read-done') {
    const now = !isRead(s, i);
    setRead(s, i, now);
    if (!now) { rerender(); return; }
    if (maskOf(s) === ALL_DONE) {
      toast('All four readings done. Well done!');
      location.hash = `#/day/${s}`;
    } else {
      const j = [1, 2, 3].map(k => (i + k) % 4).find(k => !isRead(s, k));
      location.hash = `#/read/${s}/${j}`;
    }
  } else if (a === 'start') {
    S.startDate = el.dataset.date;
    save();
    updateBadge();
    rerender();
    toast(S.startDate === todayIso() ? 'Starting today. Enjoy your reading!' : `Starting ${fmtLong(S.startDate)}`);
  } else if (a === 'font') {
    setFont(S.fontScale + 0.1 * +el.dataset.step);
  } else if (a === 'theme') {
    S.theme = el.dataset.value; save(); applyPrefs(); rerender();
  } else if (a === 'gcal') {
    window.open(googleCalendarUrl(), '_blank', 'noopener');
  } else if (a === 'ics') {
    downloadIcs();
  } else if (a === 'backup') {
    downloadBackup();
  } else if (a === 'restore') {
    document.getElementById('restore-file').click();
  } else if (a === 'install' && installPrompt) {
    installPrompt.prompt();
    installPrompt.userChoice.finally(() => { installPrompt = null; rerender(); });
  }
});

function setFont(v) {
  S.fontScale = Math.round(Math.min(FONT_MAX, Math.max(FONT_MIN, v)) * 100) / 100;
  save();
  applyPrefs();
}

function bindSettings() {
  keepStorage().then(kept => {
    const el = document.getElementById('storage-status');
    if (!el || !navigator.storage || !navigator.storage.persist) return;
    el.textContent = kept
      ? '✓ Progress is saved permanently on this phone.'
      : 'Chrome may clear progress if the phone runs very low on space. Installing the app to the home screen usually prevents this.';
  });
  const range = document.getElementById('font-range');
  range.addEventListener('input', () => {
    setFont(+range.value);
    document.getElementById('font-pct').textContent = Math.round(S.fontScale * 100) + '%';
  });
  document.getElementById('rem-time').addEventListener('change', e => {
    if (e.target.value) { S.reminderTime = e.target.value; save(); }
  });
  document.getElementById('start-date').addEventListener('change', e => {
    const v = e.target.value;
    S.startDate = isValidIso(v) ? v : null;
    save();
    updateBadge();
    toast(S.startDate ? `Tracking since ${fmtShort(S.startDate)}` : 'Start date cleared');
  });
  document.getElementById('restore-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data.done !== 'object') throw new Error('bad file');
      const clean = {};
      for (const [k, v] of Object.entries(data.done)) {
        if (isValidIso(k) && Number.isInteger(v) && v > 0 && v <= ALL_DONE) clean[k] = v;
      }
      S.done = clean;
      if (data.startDate && isValidIso(data.startDate)) S.startDate = data.startDate;
      if (Array.isArray(data.bookmarks)) S.bookmarks = cleanBookmarks(data.bookmarks);
      save();
      updateBadge();
      toast(`Restored ${Object.keys(clean).length} days of progress and ${S.bookmarks.length} bookmarks`);
      rerender();
    } catch (err) {
      toast("That file isn't a backup from this app");
    }
  });
}

/* ---------------- Reminder + backup files ---------------- */

function appUrl() {
  return location.href.split('#')[0];
}

function reminderStart() {
  const [hh, mm] = (S.reminderTime || '07:00').split(':').map(Number);
  const now = new Date();
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
  if (S.startDate && S.startDate > todayIso()) {
    const sd = parseIso(S.startDate);
    d = new Date(sd.getFullYear(), sd.getMonth(), sd.getDate(), hh, mm);
  } else if (d < now) {
    d = addDays(d, 1); d.setHours(hh, mm);
  }
  return d;
}
const icsTime = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

function googleCalendarUrl() {
  const start = reminderStart();
  const end = new Date(start.getTime() + 15 * 60000);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Daily Bible Reading',
    details: `Time for today's readings: ${appUrl()}`,
    dates: `${icsTime(start)}/${icsTime(end)}`,
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    recur: 'RRULE:FREQ=DAILY',
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

function download(name, type, text) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function downloadIcs() {
  const start = reminderStart();
  const end = new Date(start.getTime() + 15 * 60000);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daily Bible Reading//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:daily-bible-reading-${Date.now()}@bible-calendar`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:Daily Bible Reading',
    `DESCRIPTION:Time for today's readings: ${appUrl()}`,
    `URL:${appUrl()}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Daily Bible Reading', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ];
  download('daily-bible-reading.ics', 'text/calendar', lines.join('\r\n'));
}

function downloadBackup() {
  const data = { app: 'daily-bible-reading', version: 1, savedAt: new Date().toISOString(), startDate: S.startDate, done: S.done, bookmarks: S.bookmarks };
  download(`bible-reading-backup-${todayIso()}.json`, 'application/json', JSON.stringify(data, null, 1));
  toast('Backup saved to Downloads');
}

/* ---------------- Startup ---------------- */

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  if (location.hash.startsWith('#/settings')) rerender();
});

// A new screen starts at the top (rerender() keeps the position for in-place updates).
/* Keep the reader's place when the phone is rotated: the text re-wraps, so remember
   which verse is at the top (and how far into it) and return to it afterwards. */
let readingPlace = null;
let lastWidth = window.innerWidth;
function readerTop() {
  const bar = document.querySelector('.reader-bar');
  return bar ? bar.offsetHeight : 0;
}
function notePlace() {
  readingPlace = null;
  if (window.innerWidth !== lastWidth || window.scrollY < 1) return;
  const top = readerTop();
  for (const el of document.querySelectorAll('.scripture p.v')) {
    const r = el.getBoundingClientRect();
    if (r.bottom > top) {
      readingPlace = { el, part: Math.max(0, (top - r.top) / r.height), gap: Math.max(0, r.top - top) };
      return;
    }
  }
}
window.addEventListener('scroll', notePlace, { passive: true });
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  const p = readingPlace;
  if (!p || !p.el.isConnected) return;
  const r = p.el.getBoundingClientRect();
  window.scrollBy(0, r.top + p.part * r.height - readerTop() - p.gap);
});

let navCount = 0;
window.addEventListener('hashchange', () => { navCount++; route(); if (!document.body.classList.contains('in-reader')) window.scrollTo(0, 0); });

// When the app is reopened on a new day, move "Today" forward.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && PLAN && lastRenderedDay && lastRenderedDay !== todayIso()) {
    updateBadge();
    rerender();
  }
});

async function start() {
  applyPrefs();
  try {
    const [plan, books] = await Promise.all([
      fetch('data/plan.json').then(r => r.json()),
      fetch('data/books.json').then(r => r.json()),
    ]);
    PLAN = plan;
    BOOKS = books;
  } catch (e) {
    $main().innerHTML = '<div class="empty"><h2>Couldn’t start</h2><p>Please check your internet connection and reopen the app.</p></div>';
    return;
  }
  updateBadge();
  route();
  keepStorage();
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

start();
