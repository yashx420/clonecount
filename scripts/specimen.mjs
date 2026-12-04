#!/usr/bin/env node
// Builds the made-up "specimen" customer shown before anyone has scanned, plus the static badge.
// The specimen goes through the real engine in the browser, so its file listings are generated
// from the real signatures: run this again after "refresh.mjs --fingerprints".
//
//   node scripts/specimen.mjs

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { badgeSVG } from '../assets/stamp.js';
import { readJSON, writeJSON, ROOT } from './lib.mjs';

const fp = await readJSON('data/fingerprints.json');
const LOGIN = 'specimen_student'; // an underscore cannot appear in a real GitHub username

function pathsFromSignature(id, share, extra = []) {
  const sig = fp.signatures.find((s) => s.id === id);
  if (!sig) return extra;
  const keep = sig.features.slice(0, Math.ceil(sig.features.length * share));
  const paths = keep.map(([f]) => {
    if (f.startsWith('asset:')) return `src/assets/${f.slice(6)}`;
    if (f.startsWith('data:')) return `data/${f.slice(5)}`;
    return `src/${f}.js`;
  });
  return [...paths, ...extra];
}

const repo = (name, o = {}) => ({
  name, full_name: `${LOGIN}/${name}`, html_url: null, owner: { login: LOGIN },
  description: o.description || '', language: o.language || 'JavaScript', stargazers_count: o.stars || 0,
  fork: !!o.fork, size: o.size ?? 4200, default_branch: 'main', topics: [],
  created_at: o.created || '2026-02-10T09:00:00Z', pushed_at: o.pushed || '2026-10-01T09:00:00Z',
});

const repos = [
  repo('LearnSphere-LMS', { description: 'Final year project: an online learning platform', stars: 3, pushed: '2026-11-21T10:00:00Z', size: 18400 }),
  repo('NetflixGPT', { description: 'Movie suggestions with GPT', stars: 1, pushed: '2026-07-02T10:00:00Z' }),
  repo('CampusStay', { description: 'Rooms near campus: listings, visit slots, deposits and a roommate finder', stars: 4, pushed: '2026-08-19T10:00:00Z', size: 9800 }),
  repo('Movie-Recommender-System', { description: 'Content based movie recommender', language: 'Jupyter Notebook', pushed: '2026-05-14T10:00:00Z' }),
  repo('Fake-News-Detection', { description: 'Detecting fake news with LSTM', language: 'Python', pushed: '2026-04-03T10:00:00Z' }),
  repo('Library-Management-System', { language: 'Java', pushed: '2025-11-19T10:00:00Z' }),
  repo('netflix-clone', { language: 'HTML', pushed: '2025-08-08T10:00:00Z' }),
  repo('todo-app', { pushed: '2025-06-30T10:00:00Z', size: 310 }),
  repo('bmtc-headway-lab', { description: 'Which BMTC routes bunch by timetable, and a schedule that fixes it', language: 'Python', stars: 14, pushed: '2026-10-25T10:00:00Z', created: '2026-09-14T08:00:00Z', size: 7600 }),
  repo('hostel-mess-ledger', { description: 'Offline-first mess accounts for our hostel, used by 212 students', language: 'Kotlin', stars: 6, pushed: '2026-09-02T10:00:00Z', size: 5300 }),
  repo('portfolio', { language: 'HTML', pushed: '2026-11-02T10:00:00Z', size: 900 }),
  repo(LOGIN, { language: '', pushed: '2026-08-12T10:00:00Z', size: 4 }),
  repo('DSA-Sheet', { language: 'C++', pushed: '2026-11-25T10:00:00Z', size: 1400 }),
  repo('react', { fork: true, pushed: '2025-03-01T10:00:00Z', size: 520000 }),
];

// A repo that started from a course project and grew well past it: every Wanderlust marker file, plus its own work.
const OWN_WORK = ['visits/slotPicker', 'visits/visitCalendar', 'visits/reminderJob', 'deposits/depositLedger', 'deposits/refundRules',
  'deposits/razorpayWebhook', 'deposits/receiptPdf', 'roommates/matchScore', 'roommates/preferenceForm', 'roommates/shortlist',
  'roommates/introMessage', 'owners/ownerKyc', 'owners/payoutReport', 'owners/occupancyChart', 'search/geoIndex', 'search/commuteTime',
  'search/rentFilter', 'search/savedSearch', 'moderation/reportQueue', 'moderation/photoChecks', 'moderation/duplicateListing',
  'notify/whatsappSender', 'notify/emailDigest', 'notify/pushTopics', 'jobs/expireListings', 'jobs/nightlyBackup', 'jobs/rentReminder',
  'api/v1/listingsApi', 'api/v1/visitsApi', 'api/v1/depositsApi', 'api/v1/roommatesApi', 'tests/visitOverlap.test', 'tests/depositRefund.test',
  'tests/matchScore.test', 'tests/geoIndex.test', 'load/k6Listings', 'load/k6Search', 'docs/apiContract', 'admin/collegeList', 'admin/hostelImport',
  'admin/priceAudit', 'utils/rupees', 'utils/istDates', 'utils/phoneNumbers', 'seed/bengaluruColleges'];

const trees = {
  CampusStay: pathsFromSignature('wanderlust', 1, ['README.md', 'package.json', ...OWN_WORK.map((f) => `${f}.js`)]),
  'LearnSphere-LMS': pathsFromSignature('studynotion', 0.78, ['README.md', 'package.json', 'server/index.js', 'src/pages/Leaderboard.jsx']),
  NetflixGPT: pathsFromSignature('netflix-gpt', 0.85, ['README.md', 'package.json']),
  'Movie-Recommender-System': ['app.py', 'requirements.txt', 'movie-recommender-system.ipynb', 'tmdb_5000_movies.csv', 'tmdb_5000_credits.csv', 'movie_dict.pkl', 'similarity.pkl', 'README.md'],
  'Fake-News-Detection': ['fake_news_detection.ipynb', 'app.py', 'model.pkl', 'vectorizer.pkl', 'data/Fake.csv', 'data/True.csv', 'requirements.txt', 'README.md'],
  'Library-Management-System': ['src/Main.java', 'src/Book.java', 'src/Member.java', 'src/Library.java', 'src/DBConnection.java', 'library.sql', 'README.md'],
  'netflix-clone': ['index.html', 'style.css', 'script.js', 'images/hero.jpg', 'images/logo.png', 'README.md'],
  'todo-app': ['index.html', 'src/App.jsx', 'src/main.jsx', 'src/components/TodoItem.jsx', 'package.json'],
  'bmtc-headway-lab': ['README.md', 'pyproject.toml', 'headway/gtfs_loader.py', 'headway/corridors.py', 'headway/bunching.py', 'headway/simulate.py', 'headway/reschedule.py', 'tests/test_bunching.py', 'tests/test_reschedule.py', 'notebooks/route_500d.ipynb', 'report/findings.md', 'report/figures/headway_500d.svg'],
  'hostel-mess-ledger': ['README.md', 'app/build.gradle.kts', 'app/src/main/java/ledger/MainActivity.kt', 'app/src/main/java/ledger/sync/Outbox.kt', 'app/src/main/java/ledger/sync/ConflictResolver.kt', 'app/src/main/java/ledger/data/LedgerDao.kt', 'app/src/main/java/ledger/ui/MonthScreen.kt', 'app/src/test/java/ledger/ConflictResolverTest.kt', 'docs/field-notes.md'],
  portfolio: ['index.html', 'style.css', 'script.js', 'resume.pdf'],
  [LOGIN]: ['README.md'],
  'DSA-Sheet': ['arrays/two_sum.cpp', 'arrays/kadane.cpp', 'graphs/bfs.cpp', 'dp/lis.cpp', 'README.md'],
};

await writeJSON('data/specimen.json', {
  about: 'A made-up customer for the specimen bill. Not a real GitHub account: usernames cannot contain an underscore. The repos go through the same engine as a real scan.',
  login: LOGIN,
  repos, trees,
  // What GitHub's name search would answer for the two names that are not on the list (the repo itself included).
  live: { 'bmtc headway lab': 1, 'hostel mess ledger': 3 },
  stats: {
    'bmtc-headway-lab': { commits: 87, firstCommit: '2026-09-14T08:10:00Z', lastCommit: '2026-10-25T10:00:00Z' },
    'hostel-mess-ledger': { commits: 143, firstCommit: '2026-03-02T08:10:00Z', lastCommit: '2026-09-02T10:00:00Z' },
    'LearnSphere-LMS': { commits: 9, firstCommit: '2026-11-18T08:10:00Z', lastCommit: '2026-11-21T10:00:00Z' },
  },
}, false);

await writeFile(join(ROOT, 'badge.svg'), badgeSVG({ repo: '', commits: null, days: null, date: '' }) + '\n');
console.log('Wrote data/specimen.json and badge.svg');
