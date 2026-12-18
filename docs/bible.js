/* Daily Bible Reading — free reading (book → chapter) and search.
   Loaded before app.js; uses its shared helpers (BOOKS, loadBook, esc, S, save, ...) at run time. */
'use strict';

const OT_COUNT = 39;
const SEARCH_PAGE = 100;
let searchScope = 'all';     // 'all' | 'ot' | 'nt'
let searchLimit = SEARCH_PAGE;
let allBooksPromise = null;

const bookTitle = (b, c) => {
  const book = BOOKS[b];
  if (book.chapters === 1) return book.name;
  return `${book.name === 'Psalms' ? 'Psalm' : book.name} ${c}`;
};

/* ---------------- Book list + chapter picker ---------------- */

function viewBibleHome() {
  const last = S.lastBible;
  const grid = (from, to) => {
    let h = '<div class="book-grid">';
    for (let b = from; b < to; b++) {
      const href = BOOKS[b].chapters === 1 ? `#/bible/${b}/1` : `#/bible/${b}`;
      h += `<a class="book" href="${href}">${esc(BOOKS[b].name)}</a>`;
    }
    return h + '</div>';
  };
  return `
    <h1 class="page-title">Bible</h1>
    ${searchForm('')}
    <p class="fine search-hint">Search a word like “mercy”, a phrase, or a verse like John 3:16.</p>
    ${last && BOOKS[last.b] ? `
      <a class="row continue" href="#/bible/${last.b}/${last.c}">
        <span class="txt"><small>Continue reading</small><strong>${esc(bookTitle(last.b, last.c))}</strong></span>
        <span class="chev">›</span>
      </a>` : ''}
    <a class="row" href="#/bookmarks">
      <span class="bm-icon" aria-hidden="true">${RIBBON_SVG}</span>
      <span class="txt"><strong>Bookmarks</strong><small>${bookmarkCountLabel()}</small></span>
      <span class="chev">›</span>
    </a>
    <h2 class="section-title">Old Testament</h2>
    ${grid(0, OT_COUNT)}
    <h2 class="section-title">New Testament</h2>
    ${grid(OT_COUNT, BOOKS.length)}
    <p class="foot-note fine">Tip: while reading, tap any verse to bookmark it.<br>King James Version</p>`;
}

function viewChapters(b) {
  const book = BOOKS[b];
  let h = `
    <header class="month-head">
      <a class="icon-btn" href="#/bible" aria-label="All books">${PREV_SVG}</a>
      <h1>${esc(book.name)}</h1>
      <span style="width:3rem"></span>
    </header>
    <p class="page-sub" style="text-align:center">Choose a ${book.name === 'Psalms' ? 'psalm' : 'chapter'}</p>
    <div class="chapter-grid">`;
  for (let c = 1; c <= book.chapters; c++) h += `<a class="chap" href="#/bible/${b}/${c}">${c}</a>`;
  return h + '</div>';
}

/* ---------------- Chapter reader ---------------- */

function neighbour(b, c, step) {
  c += step;
  if (c < 1) { b -= 1; if (b < 0) return null; c = BOOKS[b].chapters; }
  else if (c > BOOKS[b].chapters) { b += 1; if (b >= BOOKS.length) return null; c = 1; }
  return { b, c };
}

function viewChapter(b, c) {
  const prev = neighbour(b, c, -1), next = neighbour(b, c, 1);
  const back = BOOKS[b].chapters === 1 ? '#/bible' : `#/bible/${b}`;
  return `
    <div class="reader-bar">
      <a class="icon-btn" href="${back}" aria-label="Back to chapters">${PREV_SVG}</a>
      <div class="rt"><div class="eyebrow">Bible</div><div>${esc(bookTitle(b, c))}</div></div>
      <button class="icon-btn" data-action="font" data-step="-1" aria-label="Smaller text">A−</button>
      <button class="icon-btn" data-action="font" data-step="1" aria-label="Larger text">A+</button>
    </div>
    <article class="scripture" id="scripture" aria-busy="true"><p class="loading" style="margin-top:20vh">Loading…</p></article>
    <nav class="chapter-nav" aria-label="Chapters">
      ${prev ? `<a class="btn" href="#/bible/${prev.b}/${prev.c}">‹ ${esc(bookTitle(prev.b, prev.c))}</a>` : '<span></span>'}
      ${next ? `<a class="btn primary" href="#/bible/${next.b}/${next.c}">${esc(bookTitle(next.b, next.c))} ›</a>` : '<span></span>'}
    </nav>`;
}

async function fillChapter(b, c, verse) {
  const el = document.getElementById('scripture');
  try {
    const text = await loadBook(b);
    const verses = text[c - 1];
    let html = `<h2>${esc(bookTitle(b, c))}</h2>`;
    verses.forEach((t, i) => { html += verseHtml(b, c, i + 1, t, i + 1 === verse); });
    if (!document.body.contains(el)) return;
    el.innerHTML = html;
    el.removeAttribute('aria-busy');
    if (verse) {
      const target = document.getElementById(`v-${b}-${c}-${verse}`);
      if (target) target.scrollIntoView({ block: 'center' });
    }
  } catch (e) {
    if (document.body.contains(el)) {
      el.innerHTML = `<div class="empty"><h2>Couldn't load the text</h2><p>Check your internet connection and try again.</p></div>`;
    }
  }
}

/* ---------------- References (e.g. "John 3:16", "1 jn 4 8", "ps 23") ---------------- */

const BOOK_ALIASES = {
  jn: 'john', jhn: 'john', mt: 'matthew', mk: 'mark', mrk: 'mark', lk: 'luke', jas: 'james',
  jdg: 'judges', dt: 'deuteronomy', sos: 'songofsolomon', songofsongs: 'songofsolomon',
  canticles: 'songofsolomon', revelations: 'revelation', phm: 'philemon', philem: 'philemon',
  ezk: 'ezekiel', jnh: 'jonah', psalm: 'psalms', pslm: 'psalms', prv: 'proverbs',
};
const normName = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function findBook(name) {
  const n = normName(name);
  const m = n.match(/^([1-3]?)([a-z]+)$/);
  if (!m || m[2].length < 2) return -1;
  const target = m[1] + (BOOK_ALIASES[m[2]] || m[2]);
  const names = BOOKS.map(bk => normName(bk.name));
  const exact = names.indexOf(target);
  if (exact >= 0) return exact;
  return names.findIndex(x => x.startsWith(target));
}

function parseReference(q) {
  const m = q.trim().match(/^([1-3]?\s*[a-z][a-z .]*?)\.?\s*(\d+)?(?:\s*[:.\s]\s*(\d+))?(?:\s*[-–]\s*\d+)?\s*$/i);
  if (!m) return null;
  if (!m[2] && normName(m[1]).length < 3) return null;   // avoid "am" → Amos
  const b = findBook(m[1]);
  if (b < 0) return null;
  const book = BOOKS[b];
  let c = m[2] ? +m[2] : null, v = m[3] ? +m[3] : null;
  if (book.chapters === 1 && c && !v && c > 1) { v = c; c = 1; }   // "Jude 3" means verse 3
  if (c && (c < 1 || c > book.chapters)) return null;
  return { b, c, v };
}

/* ---------------- Search ---------------- */

function searchForm(q) {
  return `
    <form class="search" role="search" data-search>
      <input type="search" name="q" value="${esc(q)}" placeholder="Word or verse"
        aria-label="Search the Bible" enterkeyhint="search" autocomplete="off">
      <button class="btn primary" type="submit">Search</button>
    </form>`;
}

function loadAllBooks() {
  if (!allBooksPromise) {
    allBooksPromise = Promise.all(BOOKS.map((_, b) => loadBook(b)));
    allBooksPromise.catch(() => { allBooksPromise = null; });
  }
  return allBooksPromise;
}

const normText = s => s.replace(/[\u2018\u2019]/g, "'");
const escRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches words that start with the query: "love" finds love, loved, loveth — not "beloved". */
function searchRegex(q) {
  const words = normText(q).trim().split(/\s+/).map(escRegex);
  return new RegExp('\\b' + words.join('\\s+'), 'gi');
}

function highlight(text, re) {
  let out = '', last = 0;
  re.lastIndex = 0;
  for (let m; (m = re.exec(text));) {
    out += esc(text.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
    last = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  return out + esc(text.slice(last));
}

function viewSearch(q) {
  const seg = (val, label) => `<button data-action="scope" data-value="${val}" aria-pressed="${searchScope === val}">${label}</button>`;
  return `
    <header class="month-head">
      <button class="icon-btn" data-action="back" aria-label="Back">${PREV_SVG}</button>
      <h1>Search</h1>
      <span style="width:3rem"></span>
    </header>
    ${searchForm(q)}
    <div class="seg scope" role="group" aria-label="Search in">${seg('all', 'Whole Bible')}${seg('ot', 'Old')}${seg('nt', 'New')}</div>
    <div id="results" aria-live="polite"><p class="loading" style="margin-top:2rem">Searching…</p></div>`;
}

async function fillSearch(q) {
  const el = document.getElementById('results');
  if (!q.trim()) {
    el.innerHTML = '<p class="fine search-hint" style="margin-top:0">Search a word like “mercy”, a phrase, or a verse like John 3:16.</p>';
    return;
  }
  let html = '';
  const ref = parseReference(q);
  if (ref) {
    const label = ref.c ? bookTitle(ref.b, ref.c) + (ref.v ? `:${ref.v}` : '') : BOOKS[ref.b].name;
    const href = ref.c ? `#/bible/${ref.b}/${ref.c}${ref.v ? '/' + ref.v : ''}`
      : (BOOKS[ref.b].chapters === 1 ? `#/bible/${ref.b}/1` : `#/bible/${ref.b}`);
    // Show the verse itself when one was asked for (filled in once the text is loaded).
    html += `<a class="row continue" href="${href}"><span class="txt"><small>Go to</small><strong>${esc(label)}</strong>{{VERSE}}</span><span class="chev">›</span></a>`;
  }
  try {
    const books = await loadAllBooks();
    if (!document.body.contains(el)) return;
    const verseText = ref && ref.c && ref.v ? books[ref.b][ref.c - 1][ref.v - 1] : null;
    html = html.replace('{{VERSE}}', verseText ? `<span class="vt">${esc(verseText)}</span>` : '');
    const re = searchRegex(q);
    const from = searchScope === 'nt' ? OT_COUNT : 0;
    const to = searchScope === 'ot' ? OT_COUNT : BOOKS.length;
    const hits = [];
    for (let b = from; b < to; b++) {
      books[b].forEach((verses, ci) => verses.forEach((t, vi) => {
        re.lastIndex = 0;
        if (re.test(normText(t))) hits.push([b, ci + 1, vi + 1]);
      }));
    }
    if (!hits.length) {
      html += ref ? '' : `<div class="empty"><h2>No verses found</h2><p>Try fewer words, or check the spelling. KJV spellings like “saith” and “thee” work too.</p></div>`;
    } else {
      html += `<p class="page-sub">${hits.length.toLocaleString()} ${hits.length === 1 ? 'verse' : 'verses'} found${hits.length > searchLimit ? `, showing the first ${searchLimit}` : ''}</p><div class="list">`;
      for (const [b, c, v] of hits.slice(0, searchLimit)) {
        const t = normText(books[b][c - 1][v - 1]);
        html += `<a class="row result" href="#/bible/${b}/${c}/${v}"><span class="txt"><strong>${esc(bookTitle(b, c))}:${v}</strong><span class="vt">${highlight(t, re)}</span></span></a>`;
      }
      html += '</div>';
      if (hits.length > searchLimit) html += `<button class="btn wide" data-action="more">Show more results</button>`;
    }
    el.innerHTML = html;
  } catch (e) {
    if (document.body.contains(el)) el.innerHTML = html.replace('{{VERSE}}', '') + `<div class="empty"><h2>Couldn't search</h2><p>The Bible text hasn't finished downloading. Connect to the internet and try again.</p></div>`;
  }
}

/* ---------------- Routing + actions ---------------- */

/** Handles #/bible… and #/search… routes. Returns true when it rendered the page. */
function routeBible(parts) {
  if (parts[0] === 'search') {
    const q = decodeURIComponent(parts.slice(1).join('/'));
    setActiveTab('bible');
    $main().innerHTML = viewSearch(q);
    fillSearch(q);
    if (!q.trim()) document.querySelector('[data-search] input').focus();   // ready to type
    return true;
  }
  if (parts[0] === 'bookmarks') {
    setActiveTab('bible');
    $main().innerHTML = viewBookmarks();
    fillBookmarks();
    return true;
  }
  if (parts[0] !== 'bible') return false;
  const b = /^\d+$/.test(parts[1] || '') ? +parts[1] : -1;
  const c = /^\d+$/.test(parts[2] || '') ? +parts[2] : 0;
  const v = /^\d+$/.test(parts[3] || '') ? +parts[3] : 0;
  if (b >= 0 && b < BOOKS.length && c >= 1 && c <= BOOKS[b].chapters) {
    document.body.classList.add('in-reader');
    setActiveTab(null);
    S.lastBible = { b, c };
    save();
    $main().innerHTML = viewChapter(b, c);
    window.scrollTo(0, 0);
    fillChapter(b, c, v);
    return true;
  }
  setActiveTab('bible');
  $main().innerHTML = (b >= 0 && b < BOOKS.length) ? viewChapters(b) : viewBibleHome();
  return true;
}

document.addEventListener('submit', e => {
  const form = e.target.closest('[data-search]');
  if (!form) return;
  e.preventDefault();
  const q = form.q.value.trim();
  if (!q) return;
  form.q.blur();
  searchLimit = SEARCH_PAGE;
  const target = '#/search/' + encodeURIComponent(q);
  if (location.hash === target) rerender();
  // A new search replaces the current search screen, so one Back returns to where search was opened.
  else if (location.hash.startsWith('#/search')) location.replace(target);
  else location.hash = target;
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action="scope"], [data-action="more"], [data-action="back"]');
  if (!el) return;
  if (el.dataset.action === 'back') {
    // Return to wherever search was opened from (Today or the Bible tab).
    if (navCount > 0) history.back(); else location.hash = '#/bible';
    return;
  }
  if (el.dataset.action === 'scope') { searchScope = el.dataset.value; searchLimit = SEARCH_PAGE; }
  else searchLimit += SEARCH_PAGE;
  rerender();
});

/* ---------------- Bookmarks ---------------- */

const RIBBON_SVG = '<svg viewBox="0 0 24 24"><path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.2L6 21V4.5a1 1 0 0 1 1-1z"/></svg>';
const bmKey = (b, c, v) => `${b}:${c}:${v}`;

function bookmarkSet() {
  return new Set((S.bookmarks || []).map(x => bmKey(x.b, x.c, x.v)));
}
function isBookmarked(b, c, v) {
  return (S.bookmarks || []).some(x => x.b === b && x.c === c && x.v === v);
}
function bookmarkCountLabel() {
  const n = (S.bookmarks || []).length;
  return n ? `${n} saved ${n === 1 ? 'verse' : 'verses'}` : 'Tap a verse while reading to save it';
}

/** Keep only well-formed bookmarks that point at real verses (used by restore). */
function cleanBookmarks(list) {
  const seen = new Set();
  return list.filter(x => {
    if (!x || !Number.isInteger(x.b) || !Number.isInteger(x.c) || !Number.isInteger(x.v)) return false;
    if (x.b < 0 || x.b >= BOOKS.length || x.c < 1 || x.c > BOOKS[x.b].chapters || x.v < 1) return false;
    const k = bmKey(x.b, x.c, x.v);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map(x => ({ b: x.b, c: x.c, v: x.v, t: Number(x.t) || Date.now() }));
}

function toggleBookmark(b, c, v) {
  const on = !isBookmarked(b, c, v);
  if (on) S.bookmarks = [...(S.bookmarks || []), { b, c, v, t: Date.now() }];
  else S.bookmarks = S.bookmarks.filter(x => !(x.b === b && x.c === c && x.v === v));
  save();
  return on;
}

/** One verse, tappable for bookmarking. Used by both the Bible reader and the daily readings. */
function verseHtml(b, c, v, text, highlighted) {
  const cls = ['v'];
  if (highlighted) cls.push('hl');
  if (isBookmarked(b, c, v)) cls.push('bm');
  return `<p class="${cls.join(' ')}" id="v-${b}-${c}-${v}" data-b="${b}" data-c="${c}" data-v="${v}"><sup>${v}</sup>${esc(text)}</p>`;
}

/* The bar that appears when a verse is tapped. */
let sheetVerse = null;

function openVerseSheet(p) {
  closeVerseSheet();
  const b = +p.dataset.b, c = +p.dataset.c, v = +p.dataset.v;
  sheetVerse = { b, c, v, el: p };
  p.classList.add('sel');
  const on = isBookmarked(b, c, v);
  const sheet = document.createElement('div');
  sheet.className = 'verse-sheet';
  sheet.id = 'verse-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', `${bookTitle(b, c)}:${v}`);
  sheet.innerHTML = `
    <div class="vs-ref">${esc(bookTitle(b, c))}:${v}</div>
    <button class="btn ${on ? '' : 'primary'}" data-action="bm-toggle">${RIBBON_SVG}<span>${on ? 'Remove bookmark' : 'Bookmark'}</span></button>
    <button class="icon-btn" data-action="bm-close" aria-label="Close">✕</button>`;
  document.body.appendChild(sheet);
}

function closeVerseSheet() {
  const sheet = document.getElementById('verse-sheet');
  if (sheet) sheet.remove();
  if (sheetVerse && sheetVerse.el) sheetVerse.el.classList.remove('sel');
  sheetVerse = null;
}

document.addEventListener('click', e => {
  const action = e.target.closest('[data-action="bm-toggle"], [data-action="bm-close"], [data-action="bm-remove"]');
  if (action) {
    const a = action.dataset.action;
    if (a === 'bm-toggle' && sheetVerse) {
      const { b, c, v, el } = sheetVerse;
      const on = toggleBookmark(b, c, v);
      el.classList.toggle('bm', on);
      toast(on ? `Bookmarked ${bookTitle(b, c)}:${v}` : 'Bookmark removed');
      closeVerseSheet();
    } else if (a === 'bm-close') {
      closeVerseSheet();
    } else if (a === 'bm-remove') {
      const [b, c, v] = action.dataset.key.split(':').map(Number);
      if (confirm(`Remove the bookmark for ${bookTitle(b, c)}:${v}?`)) {
        toggleBookmark(b, c, v);
        rerender();
        toast('Bookmark removed');
      }
    }
    return;
  }
  const verse = e.target.closest('.scripture p.v[data-b]');
  if (verse) {
    if (sheetVerse && sheetVerse.el === verse) closeVerseSheet();
    else openVerseSheet(verse);
    return;
  }
  if (sheetVerse && !e.target.closest('#verse-sheet')) closeVerseSheet();
});

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeVerseSheet(); });

function viewBookmarks() {
  const n = (S.bookmarks || []).length;
  return `
    <header class="month-head">
      <a class="icon-btn" href="#/bible" aria-label="Back to books">${PREV_SVG}</a>
      <h1>Bookmarks</h1>
      <span style="width:3rem"></span>
    </header>
    ${n ? `<p class="page-sub" style="text-align:center">${n} saved ${n === 1 ? 'verse' : 'verses'}, newest first</p>
      <div class="list" id="bookmarks"><p class="loading" style="margin-top:2rem">Loading…</p></div>`
    : `<div class="empty"><div class="big bm-big">${RIBBON_SVG}</div><h2>No bookmarks yet</h2>
       <p>While reading, tap any verse, then tap <strong>Bookmark</strong>. Your favorite verses will be saved here.</p></div>`}`;
}

async function fillBookmarks() {
  const el = document.getElementById('bookmarks');
  if (!el) return;
  const list = [...S.bookmarks].sort((x, y) => y.t - x.t);
  try {
    const books = new Map();
    for (const b of new Set(list.map(x => x.b))) books.set(b, await loadBook(b));
    if (!document.body.contains(el)) return;
    el.innerHTML = list.map(({ b, c, v }) => {
      const text = (books.get(b)[c - 1] || [])[v - 1] || '';
      return `<div class="row bookmark">
        <a class="txt" href="#/bible/${b}/${c}/${v}"><strong>${esc(bookTitle(b, c))}:${v}</strong><span class="vt">${esc(text)}</span></a>
        <button class="icon-btn" data-action="bm-remove" data-key="${bmKey(b, c, v)}" aria-label="Remove bookmark for ${esc(bookTitle(b, c))}:${v}">✕</button>
      </div>`;
    }).join('');
  } catch (e) {
    if (document.body.contains(el)) el.innerHTML = `<div class="empty"><h2>Couldn't load the verses</h2><p>Check your internet connection and try again.</p></div>`;
  }
}
