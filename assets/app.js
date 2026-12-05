// CloneCount UI. Plain ES modules, no framework, no build step.

import {
  prepareCatalog, classifyRepo, applyLiveCount, summarize, verifyOriginal, matchText, nameQuery,
  VERDICTS, formatIN, hash32, spanDays, mergeAdvice,
} from './engine.js';
import { createClient, mapLimit } from './github.js';
import { inkDefs, rectStamp, roundStamp, sevenSegment, barcode, badgeSVG, drawShareImage, STAMP_INK } from './stamp.js';

const $ = (sel, root = document) => root.querySelector(sel);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => window.matchMedia('(max-width: 899px)').matches;
const SEVERITY = { copy: 0, seen: 1, partial: 2, common: 3, clear: 4, skip: 5, fork: 6 };
const STAMP_LINES = { copy: ['CERTIFIED', 'TRUE COPY'], seen: ['DUPLICATE'], partial: ['LOOKS', 'FAMILIAR'], common: ['COMMON', 'NAME'], clear: ['NO MATCH', 'FOUND'] };
const CACHE_HOURS = 2;
const MAX_TREES = 40;
const MAX_LIVE = 8;

const app = {
  data: null, cat: null, client: null, run: 0, scan: null, selected: null, specimen: false, demo: false,
  copies: 0, shownCopies: 0, rate: null,
};

/* ------------------------------------------------------------- utilities */

/** Create an element. Text always goes in as text; `html` is only ever our own SVG. */
function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function store(kind) {
  try { return kind === 'session' ? window.sessionStorage : window.localStorage; } catch { return null; }
}
function readStore(kind, key) {
  try { const raw = store(kind)?.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeStore(kind, key, value) {
  try { if (value == null) store(kind)?.removeItem(key); else store(kind)?.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ }
}

function fmtDate(ts, withTime = false) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  const day = `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
  return withTime ? `${day} ${p(d.getHours())}:${p(d.getMinutes())}` : day;
}
function longDate(iso) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function siteBase() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}
function searchUrl(words) {
  return `https://github.com/search?q=${encodeURIComponent(`${words} in:name`)}&type=repositories`;
}
function plural(n, one, many) { return `${formatIN(n)} ${n === 1 ? one : many}`; }

function withTimeout(promise, ms, fallback) {
  return Promise.race([promise, pause(ms).then(() => fallback)]);
}

/* ------------------------------------------------------- copier controls */

function setStatus(text, led = 'ready') {
  $('#status').textContent = text;
  for (const node of document.querySelectorAll('[data-led]')) node.classList.toggle('is-on', node.dataset.led === led);
  $('#copier').classList.toggle('is-scanning', led === 'scan');
  $('#copier').classList.toggle('is-jammed', led === 'jam');
}
function setFeed(text) { $('#feed').textContent = text; }

function setCopies(target, instant = false) {
  app.copies = target;
  const node = $('#copies');
  if (instant || reducedMotion()) { app.shownCopies = target; node.innerHTML = sevenSegment(target); return; }
  const from = app.shownCopies, start = performance.now(), dur = 700;
  const mine = ++setCopies.token;
  const tick = (now) => {
    if (mine !== setCopies.token) return;
    // A frame's timestamp can fall just before `start`; without the floor the readout dips below zero.
    const t = Math.min(1, Math.max(0, (now - start) / dur));
    app.shownCopies = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    node.innerHTML = sevenSegment(app.shownCopies);
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
setCopies.token = 0;

function showRate(bucket, r) {
  if (bucket !== 'search' || !r) return;
  app.rate = r;
  $('#allowance').textContent = `GitHub searches left this minute: ${r.remaining} of ${r.limit}`;
}

/* ----------------------------------------------------------- data access */

async function loadData() {
  if (window.CLONECOUNT_DATA) return window.CLONECOUNT_DATA;
  const names = ['catalog', 'counts', 'fingerprints', 'ideas', 'specimen', 'accuracy'];
  const parts = await Promise.all(names.map((n) => fetch(`data/${n}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  return Object.fromEntries(names.map((n, i) => [n, parts[i]]));
}

/** Stand-in for GitHub that serves the made-up specimen customer. */
function specimenClient(spec, instant) {
  const wait = (ms) => (instant ? Promise.resolve() : pause(ms));
  const short = (full) => full.split('/')[1];
  return {
    specimen: true,
    async listRepos() { await wait(500); return spec.repos; },
    async fetchTree(full) { await wait(140 + (hash32(full) % 260)); const t = spec.trees[short(full)]; return t ? { paths: t, via: 'specimen' } : { paths: null, reason: 'unavailable' }; },
    async countByName(q) { await wait(320); return spec.live[q] ?? 1; },
    async getRepo(full) { await wait(300); const r = spec.repos.find((x) => x.full_name.toLowerCase() === full.toLowerCase()); if (!r) { const e = new Error('Not found'); e.kind = 'notfound'; throw e; } return r; },
    async commitStats(full) { await wait(300); return spec.stats[short(full)] || { commits: 3, firstCommit: '2026-08-01T10:00:00Z', lastCommit: '2026-08-01T16:00:00Z' }; },
    rate: () => ({}), hasToken: () => false, setToken() {},
  };
}

function clientFor(login, instant = false) {
  const spec = app.data.specimen;
  if (spec && login.toLowerCase() === spec.login.toLowerCase()) return specimenClient(spec, instant);
  return app.client;
}

function slimRepo(r) {
  return {
    name: r.name, full_name: r.full_name, html_url: r.html_url, description: r.description || '', language: r.language || '',
    stargazers_count: r.stargazers_count || 0, fork: !!r.fork, size: r.size || 0, pushed_at: r.pushed_at, created_at: r.created_at,
    default_branch: r.default_branch || 'main', topics: r.topics || [], owner: { login: r.owner?.login || '' },
  };
}

/* ------------------------------------------------------------------ scan */

async function scanAccount(login, client, onProgress) {
  const ctx = { cat: app.cat, fingerprints: app.data.fingerprints, counts: app.data.counts?.counts || {} };
  onProgress({ phase: 'list' });
  const listed = await client.listRepos(login, { maxWaitMs: 65000 });
  const repos = listed.map(slimRepo).sort((a, b) => (b.pushed_at || '').localeCompare(a.pushed_at || ''));
  const wantTree = new Set(repos.filter((r) => !r.fork && r.size > 0).slice(0, MAX_TREES).map((r) => r.full_name));
  let apiTrees = 4; // how many times we may fall back to GitHub's own tree API
  let done = 0;
  const results = [];
  onProgress({ phase: 'feed', done, total: repos.length });
  await mapLimit(repos, 6, async (repo) => {
    let tree = null;
    if (wantTree.has(repo.full_name)) {
      const allowApi = apiTrees > 0;
      const t = await withTimeout(client.fetchTree(repo.full_name, repo.default_branch, { stamp: repo.pushed_at, allowApi }), 14000, { paths: null, reason: 'timeout' });
      if (t.via === 'github') apiTrees--;
      tree = t.paths;
    }
    const res = classifyRepo(repo, tree, ctx);
    res.repo = repo;
    results.push(res);
    onProgress({ phase: 'feed', done: ++done, total: repos.length, res, results });
  });

  // Names we do not know: ask GitHub how many repos share them. Limited, so the best-known repos go first.
  const pending = results.filter((r) => r.needsLive)
    .sort((a, b) => b.repo.stargazers_count - a.repo.stargazers_count || (b.repo.pushed_at || '').localeCompare(a.repo.pushed_at || ''));
  let limited = null;
  let asked = 0;
  for (const r of pending) {
    if (asked >= MAX_LIVE || limited) { r.liveSkipped = true; continue; }
    try {
      onProgress({ phase: 'count', res: r, results });
      applyLiveCount(r, await client.countByName(r.liveQuery, { maxWaitMs: 0 }));
      asked++;
    } catch (err) {
      r.liveSkipped = true;
      if (err.kind === 'rate') limited = err.resetAt || Date.now() + 60000;
    }
    onProgress({ phase: 'count', results });
  }
  return { login, results, at: Date.now(), limited, truncated: listed.length >= 300 };
}

/** Remembers a bill in this browser, and forgets all but the last five so storage never fills up. */
function rememberScan(login, scan) {
  const key = login.toLowerCase();
  const recent = (readStore('local', 'cc1:recent') || []).filter((k) => k !== key);
  recent.unshift(key);
  for (const old of recent.splice(5)) writeStore('local', `cc1:scan:${old}`, null);
  writeStore('local', 'cc1:recent', recent);
  writeStore('local', `cc1:scan:${key}`, scan);
}

function scanCopies(results) {
  return summarize(results).copies;
}

function normaliseLogin(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?github\.com\//i, '').replace(/^@/, '');
  return s.split(/[/?#]/)[0].trim();
}
function validLogin(s) {
  const spec = app.data.specimen;
  if (spec && s.toLowerCase() === spec.login.toLowerCase()) return true;
  return /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(s);
}

async function startScan(login, { fresh = false } = {}) {
  const run = ++app.run;
  const isSpecimen = clientFor(login).specimen;
  $('#username').value = login;
  const cached = !fresh && !isSpecimen ? readStore('local', `cc1:scan:${login.toLowerCase()}`) : null;
  if (cached && Date.now() - cached.at < CACHE_HOURS * 3600000) {
    app.specimen = false;
    renderBill(cached, { animate: false });
    setCopies(scanCopies(cached.results), true);
    setFeed(`@${cached.login}`);
    setStatus(`Showing the bill printed at ${fmtDate(cached.at, true).slice(11)} from this browser's memory. Press START to count again.`, 'ready');
    app.cachedLogin = login;
    scrollToResult();
    return;
  }
  app.cachedLogin = null;
  const client = clientFor(login);
  const started = Date.now();
  setCopies(0, true);
  setStatus(`Looking up @${login} ...`, 'scan');
  setFeed(`@${login}`);
  renderPrinting(login);
  scrollToResult();
  try {
    const scan = await scanAccount(login, client, (p) => {
      if (run !== app.run) return;
      if (p.phase === 'list') setStatus(`Looking up @${login} ...`, 'scan');
      if (p.phase === 'feed') {
        if (p.res) { setFeed(p.res.name); addPrintingLine(p.res); setCopies(scanCopies(p.results)); }
        setStatus(p.total ? `Feeding pages: ${p.done} of ${p.total}${p.res ? ` · ${p.res.name}` : ''}` : 'Nothing on the glass.', 'scan');
      }
      if (p.phase === 'count') {
        if (p.res) setFeed(p.res.name);
        setStatus('Counting copies of the names we did not recognise ...', 'scan');
        setCopies(scanCopies(p.results));
      }
    });
    if (run !== app.run) return;
    app.specimen = isSpecimen;
    scan.specimen = isSpecimen;
    if (!isSpecimen) rememberScan(login, scan);
    renderBill(scan, { animate: true });
    setCopies(scanCopies(scan.results));
    const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
    setFeed(`DONE · ${scan.results.length} PAGES`);
    let msg = `Done. ${plural(scan.results.length, 'page', 'pages')} scanned in ${secs} s. The bill is below.`;
    if (scan.limited) msg += ' GitHub\'s search allowance ran out, so a few names were not counted. Press START in a minute to finish.';
    if (isSpecimen) msg += ' This customer is made up; the counts are real.';
    setStatus(msg, 'ready');
  } catch (err) {
    if (run !== app.run) return;
    handleScanError(err, login);
  }
}

function handleScanError(err, login) {
  clearResult();
  setCopies(0, true);
  if (err.kind === 'notfound') {
    setFeed('NO SUCH CUSTOMER');
    setStatus(`Paper jam: GitHub has no user called "${login}". Check the spelling.`, 'jam');
  } else if (err.kind === 'rate') {
    const secs = Math.max(5, Math.ceil(((err.resetAt || Date.now() + 60000) - Date.now()) / 1000));
    setFeed('OUT OF PAPER');
    if (secs <= 90) {
      setStatus(`Out of paper: GitHub allows a few searches a minute from one network. Starting again in ${secs} s ...`, 'jam');
      const run = app.run;
      pause(secs * 1000 + 800).then(() => { if (run === app.run) startScan(login, { fresh: true }); });
    } else {
      setStatus(`Out of paper: GitHub's hourly allowance for this network is used up (shared Wi-Fi does that). Try again in ${Math.ceil(secs / 60)} min, or add a token under Fine print.`, 'jam');
    }
  } else if (err.kind === 'network') {
    setFeed('NO LINE');
    setStatus(app.demo
      ? 'This preview is sealed off from the internet, so it cannot reach GitHub. Deploy the folder (two minutes on GitHub Pages) to scan real accounts. The specimen customer works here: clear the box and press START.'
      : 'No line to GitHub. Check your connection and press START again.', 'jam');
  } else {
    setFeed('ERROR');
    setStatus(`Something went wrong: ${err.message || 'unknown error'}. Press START to try again.`, 'jam');
  }
  if (!$('#bill')) showSpecimen();
}

/* ---------------------------------------------------------------- render */

function clearResult() {
  $('#result-body').replaceChildren();
  $('#result-lead').replaceChildren();
  $('#actions').hidden = true;
  app.scan = null; app.selected = null;
}

function scrollToResult() {
  const top = $('#result').getBoundingClientRect().top;
  if (top > window.innerHeight * 0.7 || top < -40) $('#result').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

function billHeader(login, at) {
  const no = String(hash32(login + new Date(at).toDateString()) % 1000000).padStart(6, '0');
  return el('header', { class: 'bill__head' },
    el('p', { class: 'bill__shop', text: 'CLONECOUNT' }),
    el('p', { class: 'bill__sub', text: 'PHOTOCOPY & PROJECT REPORTS' }),
    el('p', { class: 'bill__sub', text: 'Shop No. 404, Opp. College Gate' }),
    el('p', { class: 'bill__meta' }, el('span', { text: `BILL No. ${no}` }), el('span', { text: fmtDate(at, true) })),
    el('p', { class: 'bill__cust' }, 'CUSTOMER ', el('b', { text: `@${login}` })),
  );
}

function renderPrinting(login) {
  clearResult();
  const bill = el('article', { class: 'bill bill--printing', id: 'bill', 'aria-busy': 'true' },
    billHeader(login, Date.now()),
    el('div', { class: 'bill__cols' }, el('span', { text: 'PARTICULARS' }), el('span', { text: 'COPIES' })),
    el('ol', { class: 'bill__items', id: 'printing' }),
    el('p', { class: 'bill__printing', text: 'printing ...' }),
  );
  $('#result-body').append(el('div', { class: 'result__grid' }, el('div', { class: 'billwrap' }, bill), el('div', { class: 'result__side' })));
}

function qtyText(res) {
  if (res.needsLive && !res.liveSkipped) return '...';
  if (res.count == null) return '-';
  return formatIN(res.count);
}

const KIND_LABEL = { course: 'course project', classic: 'final-year staple', starter: 'starter project' };
const flat = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');

/** The small line under a repo name on the bill. */
function whatLine(res) {
  const p = res.project ? app.cat.byId.get(res.project) : null;
  const sameName = p && flat(p.title) === flat(res.name);
  if (res.verdict === 'copy') {
    if (res.evidence.some((e) => e.type === 'renamed')) return p.template ? `same template as ${p.title}` : `${p.title}, renamed`;
    return sameName ? 'name and files both match' : `${p.title}, files match too`;
  }
  if (res.verdict === 'partial') return res.builtOn ? `contains ${p.title}` : `partly ${p.title}`;
  if (res.verdict === 'seen') return sameName ? KIND_LABEL[p.kind] || p.title : p.title;
  if (res.verdict === 'common') return 'a crowded name';
  if (res.verdict === 'clear') return res.treeChecked ? 'name and files are new to us' : 'name is new to us';
  return res.why || '';
}

function addPrintingLine(res) {
  const list = $('#printing');
  if (!list || !VERDICTS[res.verdict].counted) return;
  list.append(el('li', { class: `item item--${res.verdict}` },
    el('div', { class: 'item__row' },
      el('span', { class: 'item__name', text: res.name }),
      el('span', { class: 'item__qty', text: qtyText(res) }),
      el('span', { class: 'item__what', text: whatLine(res) }),
    )));
}

function overallStamp(s) {
  if (!s.counted) return { lines: ['NOTHING', 'TO COUNT'], color: STAMP_INK.skip, sub: '' };
  if (!s.seenBefore) {
    return s.common
      ? { lines: ['NO MATCH', 'FOUND'], color: STAMP_INK.common, sub: `BUT ${s.common} CROWDED ${s.common === 1 ? 'NAME' : 'NAMES'}` }
      : { lines: ['NO MATCH', 'FOUND'], color: STAMP_INK.clear, sub: `ALL ${s.counted} ${s.counted === 1 ? 'PROJECT' : 'PROJECTS'}` };
  }
  return {
    lines: [`${s.seenBefore} OF ${s.counted}`, 'SEEN BEFORE'],
    color: s.copy ? STAMP_INK.copy : STAMP_INK.seen,
    sub: s.copy ? `${s.copy} CERTIFIED TRUE ${s.copy === 1 ? 'COPY' : 'COPIES'}` : '',
  };
}

function headline(s, login) {
  if (!s.total) return `@${login} has no public repositories.`;
  if (!s.counted) return 'Nothing here counts as a project: only forks, coursework or a portfolio.';
  if (!s.seenBefore) {
    return s.common
      ? `None of the ${plural(s.counted, 'project', 'projects')} matched a known one, though ${s.common === 1 ? 'one has' : `${s.common} have`} a name that plenty of other repos share.`
      : `None of the ${plural(s.counted, 'project', 'projects')} matched anything we know. That is rare.`;
  }
  const times = s.copies ? `, ${formatIN(s.copies)} times between them` : '';
  return `${s.seenBefore} of ${plural(s.counted, 'project', 'projects')} ${s.seenBefore === 1 ? 'has' : 'have'} been built before${times}.`;
}

function renderBill(scan, { animate }) {
  clearResult();
  app.scan = scan;
  const results = [...scan.results].sort((a, b) => SEVERITY[a.verdict] - SEVERITY[b.verdict] || (b.count || 0) - (a.count || 0) || a.name.localeCompare(b.name));
  const counted = results.filter((r) => VERDICTS[r.verdict].counted);
  const skipped = results.filter((r) => !VERDICTS[r.verdict].counted);
  const s = summarize(results);
  scan.summary = s;
  scan.ordered = counted;

  const items = el('ol', { class: 'bill__items' });
  counted.forEach((res, i) => {
    const id = `item-${i}`;
    const row = el('button', {
      class: 'item__row', type: 'button', id, 'aria-expanded': 'false', 'aria-controls': 'sheet',
      onclick: () => selectItem(i, true),
    },
      el('span', { class: 'item__name', text: res.name }),
      el('span', { class: 'item__qty', text: qtyText(res) }),
      el('span', { class: 'item__what', text: whatLine(res) }),
      el('span', { class: 'item__tag', text: VERDICTS[res.verdict].short }),
    );
    items.append(el('li', { class: `item item--${res.verdict}`, 'data-i': String(i) }, row));
  });
  if (!counted.length) items.append(el('li', { class: 'item item--none' }, el('div', { class: 'item__row' }, el('span', { class: 'item__name', text: 'Nothing to count' }))));

  const skippedBlock = skipped.length ? el('details', { class: 'bill__skipped' },
    el('summary', { text: `Not counted: ${skipped.length}` }),
    el('ul', {}, skipped.map((r) => el('li', {}, el('span', { text: r.name }), el('i', { text: r.verdict === 'fork' ? 'fork' : (r.why || 'not a project').replace(/\.$/, '') })))),
  ) : null;

  const totalRow = (label, value, cls = '') => el('div', { class: `total ${cls}` }, el('dt', { text: label }), el('dd', { text: value }));
  const totals = el('dl', { class: 'bill__totals' },
    totalRow('On the glass', String(s.total)),
    totalRow('Not counted', String(s.fork + s.skip)),
    totalRow('Projects counted', String(s.counted)),
    totalRow('Certified true copies', String(s.copy)),
    totalRow('Duplicates', String(s.seen)),
    s.partial ? totalRow('Looks familiar', String(s.partial)) : null,
    s.common ? totalRow('Crowded names', String(s.common)) : null,
    totalRow('No match found', String(s.clear)),
    totalRow('COPIES IN CIRCULATION', formatIN(s.copies), 'total--big'),
  );

  const st = overallStamp(s);
  const stamp = el('div', { class: `bill__stamp${animate ? ' is-thunk' : ''}`, html: rectStamp(st.lines, st.color, { sub: st.sub }) });
  const notes = [];
  if (s.unchecked) notes.push(`${plural(s.unchecked, 'repo was', 'repos were')} too large for the free file listing, so only the name was checked.`);
  if (scan.limited) notes.push('GitHub\'s search allowance ran out before every new name was counted.');
  if (scan.truncated) notes.push('Only the 300 most recently updated repos were scanned.');

  const bill = el('article', { class: `bill${animate ? ' is-fed' : ''}${scan.specimen ? ' bill--specimen' : ''}`, id: 'bill', 'aria-label': `Bill for @${scan.login}` },
    scan.specimen ? el('p', { class: 'bill__specimen', text: 'SPECIMEN' }) : null,
    billHeader(scan.login, scan.at),
    el('p', { class: 'bill__headline', text: headline(s, scan.login) }),
    el('div', { class: 'bill__cols' }, el('span', { text: 'PARTICULARS' }), el('span', { text: 'COPIES' })),
    items,
    skippedBlock,
    el('div', { class: 'bill__sum' }, totals),
    stamp,
    notes.length ? el('p', { class: 'bill__notes', text: notes.join(' ') }) : null,
    el('footer', { class: 'bill__foot' },
      el('div', { class: 'barcode', 'aria-hidden': 'true', html: barcode(scan.login) }),
      el('p', { text: 'Projects once cloned will not be taken back.' }),
      el('p', { text: 'Thank you. Visit again.' }),
      el('p', { class: 'bill__eoe', text: 'E. & O. E.' }),
    ),
  );

  const side = el('div', { class: 'sheetslot', id: 'sheetslot' });
  $('#result-lead').append(
    scan.specimen ? el('b', { text: 'Specimen bill. ' }) : '',
    scan.specimen ? 'The customer is made up; every count on it is real. ' : '',
    counted.length ? 'Pick a line on the bill to see the evidence and the fix list.' : '');
  $('#result-body').append(
    el('div', { class: 'result__grid' }, el('div', { class: 'billwrap' }, bill), el('div', { class: 'result__side' }, side)),
  );
  $('#actions').hidden = false;
  $('#rescan').hidden = !!scan.specimen;
  $('#share-x').hidden = !!scan.specimen;
  $('#copy-link').hidden = !!scan.specimen;
  updateShareLinks(scan);
  if (counted.length && !narrow()) selectItem(0, false);
}

function describeMatch(res, p) {
  const viaFiles = res.evidence.some((e) => e.type === 'structure' || e.type === 'tell');
  if (!p) {
    return res.verdict === 'common'
      ? 'Not on our list of known projects, but the name is a crowded one.'
      : 'Nothing like this on our list of known projects.';
  }
  if (p.kind === 'course') {
    if (res.verdict === 'partial' && res.builtOn) return `Part of this repo is ${p.title}, ${p.origin}. The rest is not on our list.`;
    if (res.verdict === 'partial') return `Part of the file layout matches ${p.title}, ${p.origin}.`;
    if (res.verdict === 'copy' && p.template && res.evidence.some((e) => e.type === 'renamed')) return `The files follow the same pipeline template as ${p.title}, ${p.origin}.`;
    if (!p.weak || viaFiles) return `${res.verdict === 'copy' ? 'This is' : 'The name is'} ${p.title}, ${p.origin}.`;
    return `${p.title}. Best known as ${p.origin}.`;
  }
  if (p.kind === 'classic') return `${p.title}, a final-year staple.`;
  return `${p.title}, a starter project.`;
}

function fixesFor(res, p) {
  if (res.verdict === 'clear') {
    return { title: 'Keep it that way', list: [
      'Pin it. This is the repo a reviewer should open first.',
      'Write the README like a short report: the problem, what you tried, numbers, what failed.',
      'Claim the stamp below and put it at the top of the README.',
    ] };
  }
  if (!p || res.verdict === 'common') {
    return { title: 'Make the name yours', list: [
      'Rename the repo so it says what is different about your version.',
      'Put the one thing you built that the others did not in the first line of the README.',
    ] };
  }
  if (res.builtOn && res.verdict === 'partial') {
    return { title: 'Make it clear which part is yours', list: [
      `Say in the first lines of the README what came from ${p.title} and what you added.`,
      'Put your own work first: screenshots, numbers and tests for the parts the course does not have.',
      'If the course part is no longer needed, delete it. If it is, keep it in a folder of its own.',
    ] };
  }
  const fam = app.cat.families[p.family];
  return { title: 'What to change so it stops being a copy', list: mergeAdvice(p.tips, fam ? fam.fixes : [], 6) };
}

function buildSheet(res, i) {
  const p = res.project ? app.cat.byId.get(res.project) : null;
  const v = VERDICTS[res.verdict];
  const counts = app.data.counts || {};
  const stamp = rectStamp(STAMP_LINES[res.verdict] || [v.stamp], STAMP_INK[res.verdict]);
  const sheet = el('section', { class: `sheet sheet--${res.verdict}`, id: 'sheet', 'aria-label': `Job sheet for ${res.name}`, tabindex: '-1' },
    el('header', { class: 'sheet__head' },
      el('p', { class: 'sheet__label', text: `JOB SHEET No. ${i + 1}` }),
      el('h3', { class: 'sheet__name' }, res.repo.html_url ? el('a', { href: res.repo.html_url, target: '_blank', rel: 'noopener', text: res.name }) : res.name),
      el('div', { class: 'sheet__stamp', html: stamp }),
    ),
    el('p', { class: 'sheet__match', text: describeMatch(res, p) }),
  );

  if (res.count != null) {
    const live = res.countKind === 'live';
    const words = live ? res.liveQuery : p.q;
    sheet.append(el('p', { class: 'sheet__count' },
      el('b', { text: formatIN(res.count) }),
      live ? ` other public ${res.count === 1 ? 'repo shares' : 'repos share'} this name, counted just now. ` : ` public repos on GitHub have "${words}" in their name, counted ${counts.generatedAt ? longDate(counts.generatedAt) : 'recently'}. `,
      el('a', { href: searchUrl(words), target: '_blank', rel: 'noopener', text: 'See them' }), '.',
    ));
  } else if (res.countKind === 'none') {
    sheet.append(el('p', { class: 'sheet__count', text: 'No count for this one: GitHub\'s name search cannot tell this project\'s name apart from longer names that start the same way.' }));
  } else if (res.liveSkipped) {
    sheet.append(el('p', { class: 'sheet__count', text: 'This name was not counted: GitHub only allows a few searches a minute. Scan again in a minute.' }));
  }

  const ev = res.evidence.map((e) => el('li', { text: e.text }));
  if (res.structure && res.structure.hits.length) {
    ev.push(el('li', {}, 'Files in common: ', el('code', { text: res.structure.hits.join(', ') + (res.structure.hitCount > res.structure.hits.length ? ' ...' : '') })));
  }
  if (res.verdict === 'clear' && res.treeChecked) ev.push(el('li', { text: `Closest course layout overlaps ${Math.round((res.structure?.score || 0) * 100)}%.` }));
  if (!res.treeChecked) ev.push(el('li', { text: 'The file listing could not be read (the repo is too large for the free listing service), so only the name was checked.' }));
  if (ev.length) sheet.append(el('h4', { text: 'Evidence' }), el('ul', { class: 'sheet__evidence' }, ev));

  const fx = fixesFor(res, p);
  sheet.append(el('h4', { text: fx.title }), el('ol', { class: 'sheet__fixes' }, fx.list.map((t) => el('li', { text: t }))));

  const [owner, name] = res.full.split('/');
  sheet.append(el('p', { class: 'sheet__actions' },
    el('a', { class: 'btn btn--ink', href: `#verify/${owner}/${name}`, text: res.verdict === 'clear' ? 'Claim the stamp for this repo' : 'Run the full check on this repo' }),
  ));
  return sheet;
}

function selectItem(i, fromClick) {
  const scan = app.scan;
  if (!scan) return;
  const rows = document.querySelectorAll('#bill .item__row[aria-controls]');
  const same = app.selected === i && fromClick && narrow();
  $('#sheet')?.remove();
  rows.forEach((r) => r.setAttribute('aria-expanded', 'false'));
  document.querySelectorAll('#bill .item.is-open').forEach((n) => n.classList.remove('is-open'));
  if (same) { app.selected = null; return; }
  app.selected = i;
  const res = scan.ordered[i];
  const sheet = buildSheet(res, i);
  const li = document.querySelector(`#bill .item[data-i="${i}"]`);
  li.classList.add('is-open');
  rows[i].setAttribute('aria-expanded', 'true');
  if (narrow()) li.append(sheet); else $('#sheetslot').append(sheet);
  if (fromClick) {
    if (narrow()) sheet.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    sheet.focus({ preventScroll: true });
  }
}

/* ----------------------------------------------------------------- share */

function shareText(scan) {
  const s = scan.summary;
  if (!s.counted) return 'I got my GitHub photocopied at CloneCount.';
  if (!s.seenBefore) return `I got my GitHub photocopied. None of my ${s.counted} projects matched a known tutorial.`;
  return `I got my GitHub photocopied. ${s.seenBefore} of my ${s.counted} projects have been built ${formatIN(s.copies)} times before. How original is yours?`;
}

function updateShareLinks(scan) {
  const url = `${siteBase()}#u/${scan.login}`;
  $('#share-x').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText(scan))}&url=${encodeURIComponent(url)}`;
}

/** Hands a generated file to the visitor. Returns false when it could not be saved. */
async function saveFile(filename, blob) {
  if (window.claude && typeof window.claude.use === 'function') {
    // Embedded preview: ordinary downloads are switched off there, the host saves the file instead.
    try {
      const dl = await window.claude.use('downloads');
      if (!dl) return false;
      await dl.save({ filename, data: blob });
      return true;
    } catch { return false; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  return true;
}

async function saveBillImage() {
  const scan = app.scan;
  if (!scan) return;
  const btn = $('#save-bill');
  btn.disabled = true;
  try {
    const st = overallStamp(scan.summary);
    const canvas = await drawShareImage({
      login: scan.login, date: fmtDate(scan.at), url: siteBase().replace(/^https?:\/\//, '').replace(/\/$/, ''),
      summary: scan.summary, stampLines: st.lines, stampColor: st.color, specimen: !!scan.specimen,
      items: scan.ordered.map((r) => ({ name: r.name, qty: qtyText(r), what: whatLine(r), tag: VERDICTS[r.verdict].short.toUpperCase(), verdict: r.verdict })),
    });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const ok = blob && await saveFile(`clonecount-${scan.login}.png`, blob);
    flash(btn, ok ? 'Saved' : 'Not saved');
  } catch { flash(btn, 'Not saved'); }
  btn.disabled = false;
}

function flash(btn, text) {
  const old = btn.dataset.label || btn.textContent;
  btn.dataset.label = old;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1600);
}

async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); flash(btn, 'Copied'); }
  catch {
    const ta = el('textarea', { class: 'offscreen' }); ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); flash(btn, ok ? 'Copied' : 'Select and copy it by hand');
  }
}

/* ---------------------------------------------------------------- verify */

async function startVerify(full) {
  const run = ++app.run;
  const [owner, name] = full.split('/');
  if (!owner || !name) { location.hash = ''; return; }
  const client = clientFor(owner);
  clearResult();
  setCopies(0, true);
  setFeed(name);
  setStatus(`Checking ${owner}/${name} ...`, 'scan');
  $('#result-body').append(el('div', { class: 'slip slip--busy', id: 'slip' }, el('p', { class: 'slip__label', text: 'VERIFICATION SLIP' }), el('p', { text: `Checking ${owner}/${name} ...` })));
  scrollToResult();
  try {
    const repo = slimRepo(await client.getRepo(`${owner}/${name}`, { maxWaitMs: 65000 }));
    const t = await withTimeout(client.fetchTree(repo.full_name, repo.default_branch, { stamp: repo.pushed_at, allowApi: true }), 15000, { paths: null });
    const ctx = { cat: app.cat, fingerprints: app.data.fingerprints, counts: app.data.counts?.counts || {} };
    const res = classifyRepo(repo, t.paths, ctx);
    res.repo = repo;
    if (res.needsLive) {
      try { applyLiveCount(res, await client.countByName(res.liveQuery, { maxWaitMs: 20000 })); } catch { res.liveSkipped = true; }
    }
    let stats = null;
    try { stats = await client.commitStats(repo.full_name, repo.default_branch); } catch { stats = null; }
    if (run !== app.run) return;
    renderVerify(repo, res, stats, client.specimen);
    setFeed('DONE');
    setStatus(`Checked ${repo.full_name}. The slip is below.`, 'ready');
  } catch (err) {
    if (run !== app.run) return;
    clearResult();
    if (err.kind === 'notfound') { setFeed('NOT FOUND'); setStatus(`Paper jam: there is no public repo called ${owner}/${name}.`, 'jam'); }
    else handleScanError(err, owner);
    if (!$('#bill')) showSpecimen();
  }
}

function renderVerify(repo, res, stats, specimen) {
  clearResult();
  const out = verifyOriginal(res, repo, stats);
  const p = res.project ? app.cat.byId.get(res.project) : null;
  const days = stats ? spanDays(stats.firstCommit, stats.lastCommit) : null;
  const today = fmtDate(Date.now());
  const link = `${siteBase()}#verify/${repo.full_name}`;
  const hosted = `[![CloneCount: original work, seen and verified](${siteBase()}badge.svg)](${link})`;
  const local = `[![CloneCount: original work, seen and verified](clonecount.svg)](${link})`;

  const checks = el('ul', { class: 'slip__checks' }, out.checks.map((c) => el('li', { class: c.pass ? 'is-pass' : 'is-fail' }, el('b', { text: c.pass ? 'PASS' : 'FAIL' }), el('span', { text: c.text }))));
  const stamp = out.original
    ? roundStamp('ORIGINAL', 'SEEN & VERIFIED', today, STAMP_INK.original, { id: 'v' })
    : rectStamp(res.verdict === 'copy' ? ['CERTIFIED', 'TRUE COPY'] : ['NOT', 'VERIFIED'], res.verdict === 'copy' ? STAMP_INK.copy : STAMP_INK.fail);

  const slip = el('article', { class: `slip ${out.original ? 'slip--pass' : 'slip--fail'}`, id: 'slip' },
    specimen ? el('p', { class: 'bill__specimen', text: 'SPECIMEN' }) : null,
    el('p', { class: 'slip__label', text: 'VERIFICATION SLIP' }),
    el('h3', { class: 'slip__repo' }, repo.html_url ? el('a', { href: repo.html_url, target: '_blank', rel: 'noopener', text: repo.full_name }) : repo.full_name),
    el('p', { class: 'slip__when', text: `Checked on ${today}, in this browser, against GitHub's live public data.` }),
    el('div', { class: 'slip__body' }, checks, el('div', { class: 'slip__stamp is-thunk', html: stamp })),
    el('p', { class: 'slip__verdict', text: out.original
      ? `No match with any known tutorial project${stats ? `, built over ${plural(days, 'day', 'days')} in ${plural(stats.commits, 'commit', 'commits')}` : ''}.`
      : (p && res.verdict !== 'skip' ? `${describeMatch(res, p)} The stamp is only for work that matches nothing on the list.` : 'This repo does not pass every check yet, so no stamp.') }),
  );

  if (out.original) {
    const svg = badgeSVG({ repo: repo.full_name, commits: stats?.commits ?? null, days, date: today });
    slip.append(
      el('h4', { text: 'Put the stamp in your README' }),
      el('p', { class: 'slip__how', text: 'Anyone who clicks it lands on this page and the check runs again in their browser, so it cannot be faked for long.' }),
      el('div', { class: 'slip__badge', html: svg }),
      el('p', { class: 'slip__opt' }, el('b', { text: 'With your numbers. ' }), 'Save the stamp, commit it to the repo as clonecount.svg, and paste this line:'),
      codeLine(local),
      el('p', { class: 'slip__row' },
        el('button', { class: 'btn btn--ink', type: 'button', onclick: (e) => { const btn = e.currentTarget; saveFile('clonecount.svg', new Blob([svg], { type: 'image/svg+xml' })).then((ok) => flash(btn, ok ? 'Saved' : 'Not saved')); }, text: 'Save clonecount.svg' })),
      el('p', { class: 'slip__opt' }, el('b', { text: 'Quick version. ' }), 'One line, nothing to commit, no numbers on it:'),
      codeLine(hosted),
    );
    if (app.demo) slip.append(el('p', { class: 'slip__how', text: 'The links above point at this preview. They will point at your own site once you deploy it.' }));
  } else if (p && res.verdict !== 'skip') {
    const fx = fixesFor(res, p);
    slip.append(el('h4', { text: fx.title }), el('ol', { class: 'sheet__fixes' }, fx.list.map((t) => el('li', { text: t }))));
  }
  slip.append(el('p', { class: 'slip__row' }, el('a', { class: 'btn', href: `#u/${repo.owner.login || repo.full_name.split('/')[0]}`, text: `Count all of @${repo.owner.login || repo.full_name.split('/')[0]}` })));
  $('#result-body').append(el('div', { class: 'slipwrap' }, slip));
}

function codeLine(text) {
  const btn = el('button', { class: 'btn btn--small', type: 'button', text: 'Copy' });
  btn.addEventListener('click', () => copyText(text, btn));
  return el('div', { class: 'codeline' }, el('code', { text }), btn);
}

/* ----------------------------------------------------- static sections */

function renderRateCard() {
  const counts = app.data.counts?.counts || {};
  const groups = [
    ['Course projects', (p) => p.kind === 'course' && !p.weak],
    ['Final-year staples', (p) => (p.kind === 'classic' || (p.kind === 'course' && p.weak)) && !p.generic],
    ['Starters and clones', (p) => p.kind === 'starter' && !p.generic && !p.live],
  ];
  const root = $('#rate-lists');
  root.replaceChildren();
  for (const [title, test] of groups) {
    const rows = app.cat.projects.filter((p) => test(p) && counts[p.id] != null).sort((a, b) => counts[b.id] - counts[a.id]).slice(0, 12);
    root.append(el('div', { class: 'rate__col' },
      el('h3', { text: title }),
      el('ol', {}, rows.map((p) => el('li', {}, el('span', { class: 'rate__name', text: p.title }), el('span', { class: 'rate__dots', 'aria-hidden': 'true' }), el('span', { class: 'rate__n', text: formatIN(counts[p.id]) })))),
    ));
  }
  const when = app.data.counts?.generatedAt;
  $('#rate-when').textContent = when ? `Public GitHub repos with that name, worldwide. Counted ${longDate(when)}; recounted every week.` : 'Public GitHub repos with that name, worldwide.';
}

async function enquire(text) {
  const out = $('#enquiry-out');
  const words = text.trim();
  if (!words) { out.textContent = ''; return; }
  const counts = app.data.counts?.counts || {};
  const m = matchText(words, app.cat) || matchText(words, app.cat, true);
  out.replaceChildren();
  if (m && m.project.kind !== 'exempt' && !m.project.live && counts[m.project.id] != null) {
    const p = m.project;
    const fam = app.cat.families[p.family];
    out.append(
      el('p', {}, el('b', { text: `${p.title}: ${formatIN(counts[p.id])} copies.` }), ` ${p.kind === 'course' ? `Best known as ${p.origin}.` : p.kind === 'classic' ? 'A final-year staple.' : 'A starter project.'} `,
        el('a', { href: searchUrl(p.q), target: '_blank', rel: 'noopener', text: 'See them' }), '.'),
      el('p', { class: 'enquiry__tip', text: `If you still want to build it: ${(p.tips && p.tips[0]) || (fam && fam.fixes[0]) || ''}` }),
    );
    return;
  }
  out.append(el('p', { text: 'Not on the card. Counting on GitHub ...' }));
  try {
    const q = nameQuery(words);
    const n = await app.client.countByName(q, { maxWaitMs: 20000 });
    const verdict = n < 20 ? 'Almost nobody has built this. Good sign.' : n < 300 ? 'A few people have. Find what they missed.' : 'Crowded. You will need an angle.';
    out.replaceChildren(el('p', {}, el('b', { text: `${formatIN(n)} public ${n === 1 ? 'repo has' : 'repos have'} those words in the name.` }), ` ${verdict} `, el('a', { href: searchUrl(q), target: '_blank', rel: 'noopener', text: 'See them' }), '.'));
  } catch (err) {
    out.replaceChildren(el('p', { text: err.kind === 'rate' ? 'Not on the card, and GitHub\'s search allowance is used up for the moment. Try again in a minute.' : app.demo ? 'Not on the card. A live count needs GitHub, which this preview cannot reach.' : 'Not on the card, and GitHub could not be reached for a live count.' }));
  }
}

function renderIdeas() {
  const ideas = app.data.ideas?.ideas || [];
  const counts = app.data.counts?.ideas || {};
  const root = $('#idea-list');
  root.replaceChildren();
  ideas.forEach((idea, i) => {
    const n = el('b', { class: 'idea__n', text: counts[idea.id] != null ? formatIN(counts[idea.id]) : '?' });
    const recount = el('button', { class: 'idea__recount', type: 'button', text: 'Recount' });
    recount.addEventListener('click', async () => {
      recount.disabled = true;
      try { n.textContent = formatIN(await app.client.countByName(idea.q, { maxWaitMs: 15000 })); flash(recount, 'Counted'); }
      catch { flash(recount, app.demo ? 'Needs the live site' : 'Try in a minute'); }
      recount.disabled = false;
    });
    root.append(el('article', { class: 'idea', style: `--tilt:${((hash32(idea.id) % 9) - 4) / 10}deg` },
      el('div', { class: 'idea__count' }, el('span', { text: 'COPIES FOUND' }), n),
      el('p', { class: 'idea__for', text: `Sheet ${String(i + 1).padStart(2, '0')} · ${idea.for}` }),
      el('h3', { text: idea.title }),
      el('p', { class: 'idea__pitch', text: idea.pitch }),
      el('p', { class: 'idea__hard' }, el('b', { text: 'The hard part: ' }), idea.hard),
      el('p', { class: 'idea__start' }, el('b', { text: 'Start with: ' }),
        idea.start.flatMap((s, k) => [k ? '; ' : '', s.url ? el('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.label }) : s.label])),
      el('p', { class: 'idea__foot' },
        el('a', { href: searchUrl(idea.q), target: '_blank', rel: 'noopener', text: `Repos named "${idea.q}"` }), recount),
    ));
  });
}

function renderFacts() {
  const projects = app.cat.projects.filter((p) => p.kind !== 'exempt');
  const sigs = app.data.fingerprints?.signatures?.length || 0;
  for (const node of document.querySelectorAll('[data-fact="projects"]')) node.textContent = String(projects.length);
  for (const node of document.querySelectorAll('[data-fact="signatures"]')) node.textContent = String(sigs);
  const acc = app.data.accuracy;
  const line = $('#accuracy-line');
  if (acc && acc.positives && line) {
    const found = acc.positives.copy + (acc.positives.builtOn || 0);
    const stray = acc.negatives.builtOn || 0;
    line.textContent = `In our last check (${longDate(acc.checkedAt)}), the file test on its own, with names hidden, recognised ${found} of ${acc.positives.n} repos that carry a known course name. Of ${acc.negatives.n} repos found by unrelated searches it called ${acc.negatives.copy} a copy${stray ? ` and said ${stray} ${stray === 1 ? 'contains' : 'contain'} a course project` : ''}.`;
  }
}

async function showSpecimen() {
  const spec = app.data.specimen;
  if (!spec) return;
  const scan = await scanAccount(spec.login, specimenClient(spec, true), () => {});
  scan.specimen = true;
  app.specimen = true;
  renderBill(scan, { animate: false });
  setCopies(scanCopies(scan.results), true);
}

/* ---------------------------------------------------------------- routing */

function route() {
  let hash = location.hash.slice(1);
  try { hash = decodeURIComponent(hash); } catch { /* keep the raw text */ }
  if (hash.startsWith('u/')) {
    const login = normaliseLogin(hash.slice(2));
    if (validLogin(login)) return startScan(login);
  }
  if (hash.startsWith('verify/')) return startVerify(hash.slice(7));
  if (hash && document.getElementById(hash)) return null; // a link to a section of the page, not a route
  if (!app.scan && !$('#slip') && !$('#bill')) { app.run++; showSpecimen(); setStatus('Ready. Put a username on the glass and press START.', 'ready'); setFeed('PLACE USERNAME FACE DOWN'); }
  return null;
}

function onSubmit(e) {
  e.preventDefault();
  const input = $('#username');
  let login = normaliseLogin(input.value);
  if (!login && app.data.specimen) login = app.data.specimen.login;
  if (!validLogin(login)) {
    setFeed('?');
    setStatus('That does not look like a GitHub username. Letters, numbers and single hyphens only.', 'jam');
    input.focus();
    return;
  }
  const target = `#u/${login}`;
  if (location.hash === target) startScan(login, { fresh: true });
  else location.hash = target;
}

function wireToken() {
  const input = $('#token');
  const saved = readStore('session', 'cc1:token');
  if (saved) { app.client.setToken(saved); $('#token-state').textContent = 'A token is in use for this tab.'; }
  $('#token-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = input.value.trim();
    app.client.setToken(t);
    writeStore('session', 'cc1:token', t || null);
    input.value = '';
    $('#token-state').textContent = t ? 'Token set for this tab. It is sent only to api.github.com.' : 'No token in use.';
  });
  $('#token-forget').addEventListener('click', () => {
    app.client.setToken(''); writeStore('session', 'cc1:token', null);
    $('#token-state').textContent = 'No token in use.';
  });
}

async function boot() {
  document.body.insertAdjacentHTML('beforeend', inkDefs());
  $('#copies').innerHTML = sevenSegment(0);
  app.data = await loadData();
  if (!app.data.catalog) { setStatus('The data files did not load. If you opened index.html straight from disk, run "npm start" instead.', 'jam'); return; }
  app.demo = !!app.data.demo;
  app.cat = prepareCatalog(app.data.catalog);
  app.client = createClient({
    // A sealed preview cannot reach GitHub at all, so do not try: fail at once and let the page say why.
    fetch: app.demo ? () => Promise.reject(new TypeError('This preview has no network access.')) : undefined,
    onRate: showRate,
    onWait: (ms) => setStatus(`GitHub allows one network a few searches a minute. Waiting ${Math.ceil(ms / 1000)} s for the next lot ...`, 'scan'),
  });
  document.documentElement.classList.toggle('is-demo', app.demo);

  renderRateCard();
  renderIdeas();
  renderFacts();
  wireToken();

  $('#scan-form').addEventListener('submit', onSubmit);
  $('#scan-form').addEventListener('reset', () => { app.run++; history.replaceState(null, '', location.pathname + location.search); app.scan = null; clearResult(); showSpecimen(); setCopies(0, true); setFeed('PLACE USERNAME FACE DOWN'); setStatus('Cleared. Put a username on the glass and press START.', 'ready'); });
  $('#save-bill').addEventListener('click', saveBillImage);
  $('#copy-link').addEventListener('click', (e) => app.scan && copyText(`${siteBase()}#u/${app.scan.login}`, e.currentTarget));
  $('#rescan').addEventListener('click', () => app.scan && startScan(app.scan.login, { fresh: true }));
  $('#enquiry').addEventListener('submit', (e) => { e.preventDefault(); enquire($('#enquiry-q').value); });
  window.addEventListener('hashchange', route);
  window.matchMedia('(max-width: 899px)').addEventListener('change', () => { if (app.scan && app.selected != null) { const i = app.selected; app.selected = null; selectItem(i, false); } });
  if (app.demo && app.data.specimen) $('#username').value = app.data.specimen.login;
  route();
}

boot();
