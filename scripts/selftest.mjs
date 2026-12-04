#!/usr/bin/env node
// Offline checks for the engine and the data files. No network.
//
//   node scripts/selftest.mjs      (also: npm test)

import assert from 'node:assert/strict';
import {
  prepareCatalog, matchText, isGenericName, treeFeatures, classifyRepo, applyLiveCount, summarize,
  verifyOriginal, formatIN, nameQuery, mergeAdvice,
} from '../assets/engine.js';
import { readJSON } from './lib.mjs';

const catalog = await readJSON('data/catalog.json');
const counts = await readJSON('data/counts.json');
const ideas = await readJSON('data/ideas.json');
const fingerprints = await readJSON('data/fingerprints.json');
const specimen = await readJSON('data/specimen.json');
const cat = prepareCatalog(catalog);
const ctx = { cat, fingerprints, counts: counts.counts };

let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ok    ${name}`); }
  catch (err) { failed++; console.log(`  FAIL  ${name}\n        ${String(err.message).split('\n')[0]}`); }
}
const repoOf = (name, o = {}) => ({ name, full_name: `someone/${name}`, owner: { login: 'someone' }, description: '', topics: [], fork: false, size: 500, ...o });
const idOf = (name) => { const m = matchText(name, cat); return m ? m.project.id : null; };

console.log('Data files');
test('catalogue ids are unique and well formed', () => {
  const seen = new Set();
  for (const p of catalog.projects) {
    assert.ok(!seen.has(p.id), `duplicate id ${p.id}`); seen.add(p.id);
    assert.ok(['course', 'classic', 'starter', 'exempt'].includes(p.kind), `${p.id}: kind`);
    if (p.kind !== 'exempt') assert.ok(catalog.families[p.family], `${p.id}: unknown family ${p.family}`);
    if (p.kind === 'course') assert.ok(p.origin, `${p.id}: a course project needs an origin`);
    assert.ok(p.q || p.live, `${p.id}: no search words`);
  }
  for (const t of catalog.tells) assert.ok(seen.has(t.project), `tell ${t.file}: unknown project ${t.project}`);
});
test('every countable project has a count', () => {
  const missing = catalog.projects.filter((p) => !p.live && !p.nocount && counts.counts[p.id] == null).map((p) => p.id);
  assert.deepEqual(missing, []);
});
test('every idea has a count, a pitch and a place to start', () => {
  for (const i of ideas.ideas) {
    assert.ok(counts.ideas[i.id] != null, `${i.id}: no count`);
    assert.ok(i.title && i.pitch && i.hard && i.start.length, `${i.id}: incomplete`);
    for (const s of i.start) if (s.url) assert.match(s.url, /^https:\/\//, `${i.id}: link`);
  }
});
test('every signature belongs to a catalogue project and is big enough', () => {
  for (const s of fingerprints.signatures) {
    assert.ok(cat.byId.has(s.id), `signature for unknown project ${s.id}`);
    assert.ok(s.features.length >= 10, `${s.id}: only ${s.features.length} files`);
  }
});

console.log('Names');
const NAMES = {
  StudyNotion: 'studynotion', 'study-notion-edtech': 'studynotion', 'devTinder-web': 'devtinder',
  NetflixGPT: 'netflix-gpt', 'netflix-gpt': 'netflix-gpt', 'Netflix-Clone': 'clone-netflix', netflixclone: 'clone-netflix',
  'netflix-data-analysis': 'netflix-analysis', iNotebook: 'inotebook', TextUtils: 'textutils', Prescripto: 'prescripto',
  'todo-app': 'todo', 'To-Do-List': 'todo', 'Weather-Forecast': 'weather', 'E-commerce': 'ecommerce',
  'WhatsApp-Clone': 'clone-whatsapp', 'whatsapp-chat-analyzer': 'whatsapp-chat-analysis', 'youtube-clone': 'clone-youtube',
  'Fake-News-Detection': 'fake-news', 'Movie-Recommender-System': 'movie-recommender', 'sms-spam-classifier': 'sms-spam',
  'Bangalore-House-Price-Prediction': 'bengaluru-house-price', 'Library-Management-System': 'library-management',
  'diabetes-prediction': 'diabetes', 'Text-Summarizer': 'text-summarization', 'Authentication-System': 'auth',
  mlproject: 'mlproject', 'food-del': 'food-del', 'Food-Delivery-App': 'food-delivery', LMS: 'lms',
  portfolio: 'portfolio', DSA: 'coursework', 'Sem-5-Lab': 'coursework', 'my-first-repo': 'coursework',
  'image-gallery': 'image-gallery', 'Pinterest-Clone': 'clone-pinterest', 'grocery-store-app': 'grocery-store', 'Blinkit-Clone': 'clone-blinkit',
  // Names that must NOT match: an original project should not be caught by a word it happens to contain.
  LearnSphere: null, 'todo-crdt-sync': null, 'diabetes-diet-planner': null, 'bmtc-headway': null,
  'kannada-braille': null, 'lake-watch': null, CampusConnect: null,
};
for (const [name, want] of Object.entries(NAMES)) test(`${name} -> ${want || 'no match'}`, () => assert.equal(idOf(name), want));
test('"Machine-Learning" is not taken for an e-learning platform', () => assert.notEqual(idOf('Machine-Learning'), 'lms'));
test('"ML-Project" is not taken for the mlproject course template', () => assert.notEqual(idOf('ML-Project'), 'mlproject'));
test('names made only of tech words are recognised as such', () => {
  assert.ok(isGenericName('react-app')); assert.ok(isGenericName('python-project')); assert.ok(!isGenericName('lake-watch'));
});
test('search words drop version numbers', () => assert.equal(nameQuery('BMTC-HeadwayLab-v2'), 'bmtc headway lab'));

console.log('Files');
const sig = fingerprints.signatures[0];
const pathsFor = (features) => features.map(([f]) => (f.startsWith('asset:') ? `public/${f.slice(6)}` : f.startsWith('data:') ? `data/${f.slice(5)}` : `src/${f}.js`));
test('framework scaffolding is ignored', () => {
  const { features } = treeFeatures(['ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-20x20@1x.png', 'public/logo192.png', 'vite.config.js', 'src/App.test.js', 'src/index.js', 'node_modules/x/y.js', 'src/LakeMask.py']);
  assert.deepEqual([...features], ['lakemask']);
});
test(`a renamed ${sig.id} is caught by its files`, () => {
  const res = classifyRepo(repoOf('LearnSphere'), pathsFor(sig.features.slice(0, Math.ceil(sig.features.length * 0.8))), ctx);
  assert.equal(res.verdict, 'copy'); assert.equal(res.project, sig.id);
  assert.ok(res.evidence.some((e) => e.type === 'renamed'));
});
test('a repo several times the size of a copy is built on the project, not a copy of it', () => {
  const big = fingerprints.signatures.find((x) => x.code > 0);
  const own = Array.from({ length: big.code * 3 + 20 }, (_, i) => `src/own/feature${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}module.js`);
  const res = classifyRepo(repoOf('FieldTrip-Planner'), [...pathsFor(big.features), ...own], ctx);
  assert.equal(res.verdict, 'partial'); assert.equal(res.project, big.id); assert.ok(res.builtOn);
  assert.ok(res.evidence.some((e) => e.type === 'extended'));
  // The same files with nothing added are a copy.
  assert.equal(classifyRepo(repoOf('FieldTrip-Planner'), pathsFor(big.features), ctx).verdict, 'copy');
});
test('a handful of shared file names is not enough', () => {
  const res = classifyRepo(repoOf('LearnSphere'), [...pathsFor(sig.features.slice(0, 4)), 'src/a1.js', 'src/b2.js', 'src/c3.js'], ctx);
  assert.notEqual(res.verdict, 'copy');
});
test('a stock dataset gives a tutorial away', () => {
  const res = classifyRepo(repoOf('film-night'), ['app.py', 'notebook.ipynb', 'data/tmdb_5000_movies.csv'], ctx);
  assert.equal(res.verdict, 'seen'); assert.equal(res.project, 'movie-recommender');
});
test('an unknown name with unknown files asks for a live count, then clears', () => {
  const res = classifyRepo(repoOf('lake-watch'), ['lakes/mask.py', 'lakes/ndwi.py', 'lakes/report.py', 'README.md'], ctx);
  assert.equal(res.verdict, 'clear'); assert.ok(res.needsLive); assert.equal(res.liveQuery, 'lake watch');
  applyLiveCount(res, 9); assert.equal(res.verdict, 'clear'); assert.equal(res.count, 8);
});
test('an unknown but crowded name is called common', () => {
  const res = classifyRepo(repoOf('campus-connect'), ['a/one.py', 'a/two.py', 'a/three.py'], ctx);
  applyLiveCount(res, 5000); assert.equal(res.verdict, 'common');
});
test('a description counts only when it names a project outright', () => {
  const files = ['a/one.py', 'a/two.py', 'a/three.py', 'a/four.py'];
  const by = (description, topics = []) => classifyRepo(repoOf('flixify', { description, topics }), files, ctx);
  assert.equal(by('A clone of Netflix built with React').project, 'clone-netflix');
  assert.equal(by('', ['netflix-clone', 'react']).project, 'clone-netflix');
  assert.equal(by('Fake news detection with an LSTM').project, 'fake-news');
  // Words that merely appear somewhere in a long sentence are not a match ...
  assert.equal(by('Detection of road damage, with a news feed for fake and real reports from the city').project, null);
  // ... and neither is an umbrella phrase such as "management system".
  assert.equal(by('Ticket management system with SLA timers').project, null);
  assert.equal(by('Image to text converter using Tesseract').project, null);
  assert.equal(by('', ['chat', 'bot', 'weather']).project, null);
});
test('forks, profile READMEs, portfolios and coursework are not counted', () => {
  assert.equal(classifyRepo(repoOf('react', { fork: true }), null, ctx).verdict, 'fork');
  assert.equal(classifyRepo(repoOf('someone'), ['README.md'], ctx).verdict, 'skip');
  assert.equal(classifyRepo(repoOf('someone.github.io'), ['index.html'], ctx).verdict, 'skip');
  assert.equal(classifyRepo(repoOf('DSA-Sheet'), ['a.cpp', 'b.cpp', 'c.cpp'], ctx).verdict, 'skip');
  assert.equal(classifyRepo(repoOf('python-project'), ['a.py', 'b.py', 'c.py'], ctx).verdict, 'skip');
});

test('a repo with many stars is the original, not a copy', () => {
  const res = classifyRepo(repoOf('namaste-react', { stargazers_count: 4200 }), ['src/a.js', 'src/b.js', 'src/c.js'], ctx);
  assert.equal(res.verdict, 'skip'); assert.match(res.why, /4,200 stars/);
  assert.equal(classifyRepo(repoOf('namaste-react', { stargazers_count: 3 }), ['src/a.js', 'src/b.js', 'src/c.js'], ctx).verdict, 'seen');
});

console.log('Specimen bill');
const results = specimen.repos.map((repo) => {
  const res = classifyRepo(repo, specimen.trees[repo.name] || null, ctx);
  if (res.needsLive) applyLiveCount(res, specimen.live[res.liveQuery] ?? 1);
  return res;
});
const verdictOf = (name) => results.find((r) => r.name === name).verdict;
const WANT = {
  'LearnSphere-LMS': 'copy', NetflixGPT: 'copy', CampusStay: 'partial', 'Movie-Recommender-System': 'seen', 'Fake-News-Detection': 'seen',
  'Library-Management-System': 'seen', 'netflix-clone': 'seen', 'todo-app': 'seen', 'bmtc-headway-lab': 'clear',
  'hostel-mess-ledger': 'clear', portfolio: 'skip', [specimen.login]: 'skip', 'DSA-Sheet': 'skip', react: 'fork',
};
for (const [name, want] of Object.entries(WANT)) test(`${name} -> ${want}`, () => assert.equal(verdictOf(name), want));
test('the renamed copy is named as StudyNotion', () => assert.equal(results.find((r) => r.name === 'LearnSphere-LMS').project, 'studynotion'));
test('the repo that grew past its course project is not called a copy', () => {
  const r = results.find((x) => x.name === 'CampusStay');
  assert.equal(r.project, 'wanderlust'); assert.ok(r.builtOn); assert.ok(r.evidence.some((e) => e.type === 'extended'));
});
test('totals add up', () => {
  const s = summarize(results);
  assert.equal(s.total, 14); assert.equal(s.counted, 10); assert.equal(s.seenBefore, 8); assert.equal(s.clear, 2);
  assert.equal(s.copy, 2); assert.equal(s.partial, 1);
  assert.ok(s.copies > 100000);
});
test('the stamp goes to original work with real history, and to nothing else', () => {
  const pick = (name) => [results.find((r) => r.name === name), specimen.repos.find((r) => r.name === name), specimen.stats[name]];
  assert.equal(verifyOriginal(...pick('bmtc-headway-lab')).original, true);
  assert.equal(verifyOriginal(...pick('LearnSphere-LMS')).original, false);
  const [res, repo] = pick('hostel-mess-ledger');
  assert.equal(verifyOriginal(res, repo, { commits: 3, firstCommit: '2026-08-01T10:00:00Z', lastCommit: '2026-08-01T16:00:00Z' }).original, false);
  assert.equal(verifyOriginal(res, repo, null).original, false);
  // Repos that are set aside (coursework, a profile README, an empty repo) get no stamp, however many commits they have.
  const busy = { commits: 300, firstCommit: '2025-01-01T10:00:00Z', lastCommit: '2026-08-01T16:00:00Z' };
  for (const name of ['DSA-Sheet', 'portfolio', specimen.login]) assert.equal(verifyOriginal(...pick(name).slice(0, 2), busy).original, false, name);
});
test('numbers use Indian digit grouping', () => assert.equal(formatIN(148221), '1,48,221'));
test('no fix list says the same thing twice', () => {
  const merged = mergeAdvice(['Search by distance with a 2dsphere index and cluster the map pins.'],
    ['Search by distance with a geospatial index, and cluster the pins on the map.', 'Add payments with a webhook and an idempotency key.']);
  assert.equal(merged.length, 2);
  for (const p of catalog.projects) {
    const fam = catalog.families[p.family];
    if (!fam) continue;
    const list = mergeAdvice(p.tips, fam.fixes, 6);
    assert.ok(list.length >= 3, `${p.id}: only ${list.length} fixes left`);
    for (const tip of p.tips || []) assert.ok(list.includes(tip) || list.length === 6, `${p.id}: a project tip was dropped`);
  }
});

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
