#!/usr/bin/env node
// Regenerates the data files from live GitHub data. No paid services, no AI model.
//
//   node scripts/refresh.mjs --counts         how many repos carry each known name (weekly)
//   node scripts/refresh.mjs --fingerprints   file-structure signatures of the course projects (monthly)
//   node scripts/refresh.mjs --all
//   node scripts/refresh.mjs --fingerprints --only studynotion,devtinder
//   node scripts/refresh.mjs --refilter       no network: re-apply engine.js's file filters to the stored signatures
//
// Set GITHUB_TOKEN to raise GitHub's limits (the Actions workflow does this for you).

import { treeFeatures, scoreSignatures, hash32, keepsFeature, codeCount, DEFAULT_THRESHOLDS } from '../assets/engine.js';
import { readJSON, writeJSON, args, pacedClient, cachedTree, slim, mapLimit } from './lib.mjs';

const { flag, value } = args();
const doCounts = flag('counts') || flag('all');
const doPrints = flag('fingerprints') || flag('all');
const doRefilter = flag('refilter') && !doPrints;
const only = value('only') ? new Set(value('only').split(',')) : null;
if (!doCounts && !doPrints && !doRefilter) {
  console.log('Usage: node scripts/refresh.mjs --counts | --fingerprints | --all | --refilter [--only id,id]');
  process.exit(1);
}

const catalog = await readJSON('data/catalog.json');
const ideas = await readJSON('data/ideas.json');
const client = pacedClient();
const today = new Date().toISOString();

/* ------------------------------------------------------------------ counts */

if (doCounts) {
  const prev = (await readJSON('data/counts.json')) || { counts: {}, ideas: {} };
  const counts = { ...prev.counts };
  const ideaCounts = { ...prev.ideas };
  const jobs = [
    ...catalog.projects.filter((p) => !p.live && !p.nocount).map((p) => ({ id: p.id, q: p.q, into: counts })),
    ...ideas.ideas.map((i) => ({ id: i.id, q: i.q, into: ideaCounts })),
  ].filter((j) => !only || only.has(j.id));
  // GitHub's name search matches word prefixes, so a few names ("food-del" also finds "food-delivery") cannot be counted honestly.
  for (const p of catalog.projects) if (p.live || p.nocount) delete counts[p.id];
  console.log(`Counting ${jobs.length} names ...`);
  let failed = 0;
  for (const j of jobs) {
    try {
      j.into[j.id] = await client.countByName(j.q);
      console.log(String(j.into[j.id]).padStart(9), j.q);
    } catch (err) {
      failed++;
      console.error(`  failed: ${j.q}: ${err.message} (keeping previous value)`);
    }
  }
  await writeJSON('data/counts.json', {
    generatedAt: today,
    source: 'GitHub repository search, public repos with these words in the name (worldwide)',
    counts, ideas: ideaCounts,
  });
  console.log(`Wrote data/counts.json (${failed} failed)`);
}

/* ------------------------------------------------------------ fingerprints */

// Tuning knobs for signatures. check.mjs measures what these choices do.
const REFS_WANTED = 12;        // reference repos per project
const MIN_FRACTION = 0.5;      // a file must be in at least half the references
const MAX_BACKGROUND = 0.04;   // ... and in under 4% of unrelated repos
const TOP_K = 60;              // files kept per signature
const MIN_FEATURES = 10;       // below this a project is matched by name only
const EVAL_WANTED = 24;        // held-out repos per project for check.mjs

const SCAFFOLD_SHARE = 0.2;    // a file in a fifth of one framework's repos is scaffolding, not a marker

// Unrelated repos, used to learn which file names are common everywhere.
const TOPIC_QUERIES = ['ecommerce', 'chat app', 'blog', 'management system', 'dashboard', 'api', 'prediction',
  'detection', 'tracker', 'booking', 'portfolio', 'todo', 'social media', 'quiz', 'weather', 'game',
  'machine learning', 'classification'];
// Repos named after a framework, used to learn what each framework's starter template contains.
const FRAMEWORK_QUERIES = ['flutter', 'android', 'react native', 'nextjs', 'shadcn', 'vite', 'react app', 'mern',
  'django', 'flask', 'fastapi', 'streamlit', 'spring boot', 'laravel', 'express', 'tailwind', 'typescript',
  'firebase', 'vue', 'angular', 'opencv', 'face detection', 'yolo', 'tensorflow', 'pytorch'];

async function candidates(queries, sort, perPage, page = 1) {
  const seen = new Map();
  for (const q of queries) {
    const d = await client.search(`${q} in:name`, { sort, perPage, page });
    for (const r of d.items || []) if (!r.fork && r.size >= 20 && !seen.has(r.full_name)) seen.set(r.full_name, slim(r));
  }
  return [...seen.values()];
}

async function withTrees(repos, wanted, minFeatures = 8) {
  const out = [];
  const owners = new Set();
  // Fetch in small batches so we stop as soon as we have enough.
  for (let i = 0; i < repos.length && out.length < wanted; i += 8) {
    const batch = repos.slice(i, i + 8);
    const trees = await mapLimit(batch, 4, (r) => cachedTree(client, r));
    batch.forEach((r, k) => {
      const t = trees[k];
      if (!t.paths || owners.has(r.owner) || out.length >= wanted) return;
      const tf = treeFeatures(t.paths);
      if (tf.features.size < minFeatures) return;
      owners.add(r.owner);
      out.push({ ...r, features: [...tf.features] });
    });
  }
  return out;
}

/**
 * How many code files a plain copy of a project has: the median over repos the signature recognises.
 * The scan uses it to tell "copied the course project" from "built several times as much on top of it".
 */
function typicalCode(sig, repos) {
  const sizes = repos
    .filter((r) => { const x = scoreSignatures(new Set(r.features), { signatures: [sig] })[0]; return x.score >= DEFAULT_THRESHOLDS.copy && x.hits.length >= DEFAULT_THRESHOLDS.minHits; })
    .map((r) => codeCount(r.features)).sort((a, b) => a - b);
  return sizes.length >= 3 ? sizes[Math.floor(sizes.length / 2)] : 0;
}

function consensus(refs, bgDf, bgN, scaffold) {
  const df = new Map();
  for (const r of refs) for (const f of r.features) df.set(f, (df.get(f) || 0) + 1);
  const feats = [];
  for (const [f, n] of df) {
    const frac = n / refs.length;
    if (frac < MIN_FRACTION || scaffold.has(f)) continue;
    const bg = (bgDf.get(f) || 0) / bgN;
    if (bg >= MAX_BACKGROUND) continue;
    const w = frac * (1 - bg / MAX_BACKGROUND);
    if (w >= 0.15) feats.push([f, Math.round(w * 100) / 100]);
  }
  feats.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = feats.slice(0, TOP_K);
  return { features: top, total: Math.round(top.reduce((s, x) => s + x[1], 0) * 100) / 100 };
}

// After the lists of ignored files in engine.js change, the stored signatures and the held-out
// repos still carry the old features. This drops them, so nothing has to be fetched again.
if (doRefilter) {
  const fp = await readJSON('data/fingerprints.json');
  if (!fp) { console.error('No data/fingerprints.json to refilter.'); process.exit(1); }
  let dropped = 0;
  for (const s of fp.signatures) {
    const kept = s.features.filter(([f]) => keepsFeature(f));
    dropped += s.features.length - kept.length;
    s.features = kept;
    s.total = Math.round(kept.reduce((a, x) => a + x[1], 0) * 100) / 100;
  }
  const thin = fp.signatures.filter((s) => s.features.length < MIN_FEATURES).map((s) => s.id);
  fp.signatures = fp.signatures.filter((s) => s.features.length >= MIN_FEATURES);
  const evalSets = await readJSON('.cache/eval.json');
  const background = await readJSON('.cache/background.json');
  if (evalSets) {
    for (const list of Object.values(evalSets)) for (const r of list) r.features = r.features.filter(keepsFeature);
    await writeJSON('.cache/eval.json', evalSets, false);
    for (const s of fp.signatures) s.code = typicalCode(s, evalSets[s.id] || []) || s.code || 0;
  }
  await writeJSON('data/fingerprints.json', fp, false);
  if (background) {
    for (const r of background.held) r.features = r.features.filter(keepsFeature);
    await writeJSON('.cache/background.json', background, false);
  }
  console.log(`Refiltered: ${dropped} files dropped from signatures, ${fp.signatures.length} signatures left` +
    (thin.length ? `; now too thin and removed: ${thin.join(', ')}` : ''));
}

if (doPrints) {
  console.log('Background sample ...');
  const isTrain = (r) => hash32(r.full_name) % 5 < 3;
  const seenBg = new Set();
  const bg = [];
  const scaffold = new Set();
  for (const [kind, queries] of [['topic', TOPIC_QUERIES], ['framework', FRAMEWORK_QUERIES]]) {
    for (const q of queries) {
      const found = (await candidates([q], 'updated', 40, 2)).filter((r) => !seenBg.has(r.full_name));
      found.forEach((r) => seenBg.add(r.full_name));
      const group = await withTrees(found, 30, 4);
      bg.push(...group);
      if (kind !== 'framework') continue;
      // What do a framework's projects all contain? Those files are the starter template.
      const train = group.filter(isTrain);
      const df = new Map();
      for (const r of train) for (const f of r.features) df.set(f, (df.get(f) || 0) + 1);
      const need = Math.max(4, Math.ceil(train.length * SCAFFOLD_SHARE));
      for (const [f, n] of df) if (n >= need) scaffold.add(f);
    }
  }
  const bgTrain = bg.filter(isTrain);
  const bgHeld = bg.filter((r) => !isTrain(r));
  const bgDf = new Map();
  for (const r of bgTrain) for (const f of r.features) bgDf.set(f, (bgDf.get(f) || 0) + 1);
  console.log(`  ${bg.length} unrelated repos with file listings (${bgTrain.length} for weighting, ${bgHeld.length} held out)`);
  console.log(`  ${scaffold.size} file names set aside as framework scaffolding, e.g. ${[...scaffold].slice(0, 12).join(', ')}`);

  const prev = (await readJSON('data/fingerprints.json')) || { signatures: [] };
  const sigs = new Map(prev.signatures.map((s) => [s.id, s]));
  const evalSets = (await readJSON('.cache/eval.json')) || {};
  const refLog = (await readJSON('.cache/refs.json')) || {};
  const refSets = new Map();

  for (const p of catalog.projects.filter((x) => x.fp && (!only || only.has(x.id)))) {
    const top = await candidates(p.fp, 'stars', 30);
    top.sort((a, b) => b.stars - a.stars);
    let refs = await withTrees(top, REFS_WANTED);
    if (refs.length < 4) {
      console.log(`${p.id.padEnd(26)} only ${refs.length} usable references: name match only`);
      sigs.delete(p.id);
      continue;
    }
    // Two passes: build a consensus, drop references that do not look like it, rebuild.
    let sig = consensus(refs, bgDf, bgTrain.length, scaffold);
    const fits = (r) => scoreSignatures(new Set(r.features), { signatures: [{ id: p.id, ...sig }] })[0].score;
    const kept = refs.filter((r) => fits(r) >= 0.25);
    if (kept.length >= 4 && kept.length < refs.length) { refs = kept; sig = consensus(refs, bgDf, bgTrain.length, scaffold); }
    refLog[p.id] = refs.map((r) => `${r.full_name} (${r.stars} stars) ${r.description.slice(0, 70)}`);

    if (sig.features.length < MIN_FEATURES) {
      console.log(`${p.id.padEnd(26)} signature too thin (${sig.features.length} files): name match only`);
      sigs.delete(p.id);
    } else {
      sigs.set(p.id, { id: p.id, refs: refs.length, total: sig.total, code: 0, features: sig.features });
      console.log(`${p.id.padEnd(26)} ${String(refs.length).padStart(2)} refs, ${String(sig.features.length).padStart(2)} files: ${sig.features.slice(0, 6).map((f) => f[0]).join(', ')}`);
    }

    // Held-out repos with the same name, for check.mjs. Never the reference owners.
    const refOwners = new Set(refs.map((r) => r.owner));
    const recent = (await candidates(p.fp.slice(0, 2), 'updated', 50)).filter((r) => !refOwners.has(r.owner));
    const held = await withTrees(recent, EVAL_WANTED, 4);
    evalSets[p.id] = held.map((r) => ({ full_name: r.full_name, features: r.features }));
    refSets.set(p.id, refs);
  }

  // Files that appear in the signatures of more than three projects say "template", not "this project".
  const spread = new Map();
  for (const s of sigs.values()) for (const [f] of s.features) spread.set(f, (spread.get(f) || 0) + 1);
  for (const s of sigs.values()) {
    s.features = s.features.filter(([f]) => spread.get(f) <= 3);
    s.total = Math.round(s.features.reduce((a, x) => a + x[1], 0) * 100) / 100;
  }
  for (const [id, s] of sigs) if (s.features.length < MIN_FEATURES) sigs.delete(id);
  // Typical size of a plain copy: held-out copies first, the reference repos when there are too few of those.
  for (const [id, s] of sigs) {
    if (!refSets.has(id)) continue; // not rebuilt in this run (--only): keep what it had
    s.code = typicalCode(s, evalSets[id] || []) || typicalCode(s, refSets.get(id)) || 0;
  }

  const order = new Map(catalog.projects.map((p, i) => [p.id, i]));
  const signatures = [...sigs.values()].sort((a, b) => order.get(a.id) - order.get(b.id));
  await writeJSON('data/fingerprints.json', {
    generatedAt: today,
    method: `A file is kept when at least ${MIN_FRACTION * 100}% of the top-starred repos with the project's name contain it, under ${MAX_BACKGROUND * 100}% of unrelated repos do, and it is not part of a framework's starter template. Names only, never file contents.`,
    thresholds: prev.thresholds || { copy: DEFAULT_THRESHOLDS.copy, partial: DEFAULT_THRESHOLDS.partial, minHits: DEFAULT_THRESHOLDS.minHits },
    signatures,
  }, false);
  await writeJSON('.cache/eval.json', evalSets, false);
  await writeJSON('.cache/refs.json', refLog);
  await writeJSON('.cache/background.json', { held: bgHeld.map((r) => ({ full_name: r.full_name, features: r.features })) }, false);
  console.log(`Wrote data/fingerprints.json: ${signatures.length} signatures`);
}
