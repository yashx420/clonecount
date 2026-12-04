#!/usr/bin/env node
// Measures how well the file-structure test works, on repos it was not built from.
//
//   node scripts/check.mjs                      print the table, write data/accuracy.json
//   node scripts/check.mjs --set copy=0.5,partial=0.3,minHits=6   also store new thresholds
//   node scripts/check.mjs --strict             exit 1 if the signatures flag unrelated repos or miss most copies
//
// Needs the .cache folder left behind by "refresh.mjs --fingerprints".
//
// Positives: recently updated repos that carry a course project's name (never the repos the
//            signature was built from, never the same owners). Names are hidden from the test.
//            Some of these are empty shells or independent builds, so 100% is not expected.
// Negatives: unrelated repos (e-commerce, dashboards, ML notebooks ...) held out from weighting.

import { judgeLayout, DEFAULT_THRESHOLDS } from '../assets/engine.js';
import { readJSON, writeJSON, args } from './lib.mjs';

const { value, flag } = args();
const fp = await readJSON('data/fingerprints.json');
const evalSets = await readJSON('.cache/eval.json');
const background = await readJSON('.cache/background.json');
const catalog = await readJSON('data/catalog.json');
if (!fp || !evalSets || !background) {
  console.error('Run "node scripts/refresh.mjs --fingerprints" first: it leaves the held-out repos in .cache/.');
  process.exit(1);
}

const stored = { ...DEFAULT_THRESHOLDS, ...(fp.thresholds || {}) };
if (value('set')) {
  for (const pair of value('set').split(',')) { const [k, v] = pair.split('='); stored[k] = Number(v); }
}
const family = new Map(catalog.projects.map((p) => [p.id, p.family]));
const sigIds = new Set(fp.signatures.map((s) => s.id));

// The same judgement the scan makes from a file listing, with the repo's name withheld.
function run(T) {
  const out = { perProject: [], pos: { n: 0, copy: 0, builtOn: 0, partial: 0, other: 0 }, neg: { n: 0, copy: 0, builtOn: 0, partial: 0, examples: [] } };
  for (const id of sigIds) {
    const set = evalSets[id] || [];
    const row = { id, n: set.length, copy: 0, builtOn: 0, partial: 0, other: 0 };
    for (const r of set) {
      const { best, level } = judgeLayout(new Set(r.features), fp, T);
      // A hit on a sibling project from the same course template counts as recognised.
      const right = best && (best.id === id || family.get(best.id) === family.get(id));
      if (level === 'copy') row[right ? 'copy' : 'other']++;
      else if (level === 'extended') row[right ? 'builtOn' : 'other']++;
      else if (level === 'partial' && right) row.partial++;
    }
    out.perProject.push(row);
    for (const k of ['n', 'copy', 'builtOn', 'partial', 'other']) out.pos[k] += row[k];
  }
  for (const r of background.held) {
    const { best, level } = judgeLayout(new Set(r.features), fp, T);
    out.neg.n++;
    if (level === 'copy') out.neg.copy++;
    else if (level === 'extended') out.neg.builtOn++;
    else if (level === 'partial') out.neg.partial++;
    if (level) out.neg.examples.push(`${r.full_name} -> ${level === 'extended' ? 'built on' : level} ${best.id} (${best.score.toFixed(2)})`);
  }
  return out;
}

console.log('Threshold sweep (copy threshold; minHits fixed at ' + stored.minHits + ')');
console.log('  copy>=   recognised   wrong-project   false alarms on unrelated repos');
for (const c of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.8]) {
  const r = run({ ...stored, copy: c, partial: Math.min(stored.partial, c) });
  console.log(`  ${c.toFixed(2)}     ${String(r.pos.copy + r.pos.builtOn).padStart(4)}/${r.pos.n}      ${String(r.pos.other).padStart(4)}            ${r.neg.copy}/${r.neg.n}`);
}

const res = run(stored);
const found = res.pos.copy + res.pos.builtOn;
console.log(`\nAt the stored thresholds (copy ${stored.copy}, partial ${stored.partial}, minHits ${stored.minHits}; built-on at ${stored.extended}x and +${stored.extendedBy} code files):`);
for (const row of res.perProject) {
  console.log(`  ${row.id.padEnd(26)} ${String(row.copy + row.builtOn).padStart(2)}/${String(row.n).padEnd(3)} recognised${row.builtOn ? ` (${row.builtOn} as built on it)` : ''}, ${row.partial} partial${row.other ? `, ${row.other} taken for another project` : ''}`);
}
console.log(`  TOTAL                      ${found}/${res.pos.n} recognised (${Math.round(100 * found / Math.max(1, res.pos.n))}%): ${res.pos.copy} as copies, ${res.pos.builtOn} as built on the course project; ${res.pos.partial} more partial`);
console.log(`  Unrelated repos            ${res.neg.copy}/${res.neg.n} called a copy, ${res.neg.builtOn} called built-on, ${res.neg.partial} called familiar`);
if (res.neg.examples.length) console.log('    ' + res.neg.examples.join('\n    '));

await writeJSON('data/accuracy.json', {
  checkedAt: new Date().toISOString(),
  thresholds: { copy: stored.copy, partial: stored.partial, minHits: stored.minHits, extended: stored.extended, extendedBy: stored.extendedBy },
  note: 'File-structure test only, names hidden. Positives are recently updated repos carrying a course project name, never the reference repos or their owners; some are empty shells or independent builds, so 100% is not expected. Negatives are repos found by unrelated searches (e-commerce, dashboards, ML notebooks, framework names), held out from weighting. "builtOn" means the layout matched but the repo has several times the code of a typical copy.',
  positives: { n: res.pos.n, copy: res.pos.copy, builtOn: res.pos.builtOn, partial: res.pos.partial, otherProject: res.pos.other },
  // Repo names stay out of this file: it is published with the site. The console output above has them.
  negatives: { n: res.neg.n, copy: res.neg.copy, builtOn: res.neg.builtOn, partial: res.neg.partial },
  perProject: res.perProject,
});
if (value('set')) {
  fp.thresholds = { copy: stored.copy, partial: stored.partial, minHits: stored.minHits, extended: stored.extended, extendedBy: stored.extendedBy };
  await writeJSON('data/fingerprints.json', fp, false);
  console.log('Stored new thresholds in data/fingerprints.json');
}
console.log('Wrote data/accuracy.json');

// --strict is for the scheduled workflow: do not publish signatures that got worse.
if (flag('strict')) {
  const falseAlarms = res.neg.copy / Math.max(1, res.neg.n);
  const recognised = found / Math.max(1, res.pos.n);
  if (falseAlarms > 0.02 || recognised < 0.35) {
    console.error(`Refusing these signatures: ${(falseAlarms * 100).toFixed(1)}% false alarms (limit 2%), ${(recognised * 100).toFixed(0)}% recognised (floor 35%).`);
    process.exit(1);
  }
}
