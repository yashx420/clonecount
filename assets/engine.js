// CloneCount engine: pure functions shared by the browser app and the Node scripts.
// No network and no DOM in this file.

/* ------------------------------------------------------------------ names */

const FILLER = new Set((
  'app application apps web website site webapp project ui ux frontend front end backend back client server ' +
  'api rest react reactjs redux vue vuejs angular svelte mern mean mevn node nodejs express expressjs next nextjs ' +
  'js javascript ts typescript python py django flask fastapi streamlit java spring springboot boot php laravel ' +
  'html css scss tailwind tailwindcss bootstrap mongodb mongo mysql postgres firebase supabase flutter android ios ' +
  'kotlin swift csharp dotnet go golang rust using with in on for and the a an of my our final year main master new ' +
  'old v1 v2 v3 v4 1 2 3 4 demo mini major minor simple basic advanced full stack fullstack code repo source version ' +
  'complete updated latest official sample example college capstone fyp btech be cse ise ece team group hackathon ' +
  'gui cli tkinter pygame opencv tensorflow keras pytorch sklearn scikit cnn lstm rnn online realtime responsive ' +
  'modern vanilla vite cra native mobile desktop based powered tool platform portal'
).split(/\s+/));

const NO_SPLIT = new Set(['whatsapp', 'webapp', 'fastapi', 'ecosystem', 'restapi', 'endgame', 'filesystem', 'videogame']);
const SUFFIXES = ['application', 'website', 'webapp', 'project', 'system', 'clone', 'game', 'app', 'api'];

const SYN = {
  predictor: 'prediction', predict: 'prediction', predicting: 'prediction',
  detector: 'detection', detect: 'detection', detecting: 'detection',
  recognizer: 'recognition', recogniser: 'recognition', recognize: 'recognition', recognise: 'recognition',
  classifier: 'classification', classify: 'classification',
  recommender: 'recommendation', recommend: 'recommendation',
  analyzer: 'analysis', analyser: 'analysis', analyze: 'analysis', analyse: 'analysis', analytic: 'analysis',
  visualiser: 'visualizer', visualization: 'visualizer', visualisation: 'visualizer', visualize: 'visualizer',
  managment: 'management', mangement: 'management', mgmt: 'management',
  summariser: 'summarizer', summarisation: 'summarization',
  tumour: 'tumor', licence: 'license', shortner: 'shortener', calc: 'calculator',
  ecom: 'ecommerce', ecomm: 'ecommerce', tracking: 'tracker', forecasting: 'forecast', auth: 'authentication',
  banglore: 'bangalore', bengaluru: 'bangalore',
};

// Brand and tech names that camelCase splitting would wrongly break apart.
const GLUE = {
  'to do': 'todo', 'e commerce': 'ecommerce', 'e com': 'ecommerce', 'whats app': 'whatsapp', 'you tube': 'youtube',
  'git hub': 'github', 'linked in': 'linkedin', 'java script': 'javascript', 'type script': 'typescript',
  'pay tm': 'paytm', 'open cv': 'opencv', 'face book': 'facebook', 'tik tok': 'tiktok', 'leet code': 'leetcode',
  'mongo db': 'mongodb', 'tensor flow': 'tensorflow', 'py torch': 'pytorch', 'fast api': 'fastapi',
};

const ML_WORDS = 'prediction|detection|classification|recognition|analysis|model|ml|diagnosis|forecast';

function canonOne(tok) {
  if (tok.length > 4 && tok.endsWith('s') && !/(ss|us|is)$/.test(tok)) tok = tok.slice(0, -1);
  return SYN[tok] || tok;
}

function canon(tok) {
  if (!FILLER.has(tok) && !NO_SPLIT.has(tok)) {
    for (const suf of SUFFIXES) {
      if (tok.length - suf.length >= 3 && tok.endsWith(suf)) {
        return [canonOne(tok.slice(0, -suf.length)), suf];
      }
    }
  }
  return [canonOne(tok)];
}

/** Split a repo name or sentence into canonical lower-case tokens. */
export function tokenize(text) {
  if (!text) return [];
  const raw = String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const merged = [];
  for (let i = 0; i < raw.length; i++) {
    const glued = raw[i + 1] ? GLUE[raw[i] + ' ' + raw[i + 1]] : null;
    if (glued) { merged.push(glued); i++; } else merged.push(raw[i]);
  }
  const out = [];
  for (const t of merged) out.push(...canon(t));
  return out;
}

function significant(tokens) {
  // Single letters and bare numbers ("Java-B", "project-2") do not make a name.
  return [...new Set(tokens.filter((t) => !FILLER.has(t) && t.length > 1 && !/^\d+$/.test(t)))].sort();
}

function parsePattern(src) {
  if (src.startsWith('~')) return { src, regex: new RegExp(src.slice(1), 'i'), exact: false, slots: [], joined: '', sig: '', size: 3 };
  const exact = src.startsWith('=');
  const body = (exact ? src.slice(1) : src).replace(/@ml/g, ML_WORDS);
  const slots = body.trim().split(/\s+/).map((slot) => {
    const alts = new Set();
    for (const alt of slot.split('|')) for (const t of tokenize(alt)) alts.add(t);
    return [...alts];
  });
  const plain = slots.every((s) => s.length === 1);
  const joined = plain ? slots.map((s) => s[0]).join('') : '';
  const sig = exact && plain ? significant(slots.map((s) => s[0])).join(' ') : '';
  return { src, exact, slots, joined, sig, size: slots.length };
}

const KIND_RANK = { course: 3, classic: 2, starter: 1, exempt: 0 };

/** Turn catalog.json into a form that is fast to match against. */
export function prepareCatalog(catalog) {
  const projects = catalog.projects.map((p) => ({
    ...p,
    rank: p.generic ? 0.8 : p.kind === 'course' ? (p.weak ? 2.5 : 3) : (p.id === 'portfolio' ? 0.5 : KIND_RANK[p.kind] ?? 0),
    pats: (p.names && p.names.length ? p.names : [p.q]).map(parsePattern),
  }));
  const byId = new Map(projects.map((p) => [p.id, p]));
  const tellFiles = new Map();
  const tellDirs = new Map();
  for (const t of catalog.tells || []) (t.dir ? tellDirs : tellFiles).set(t.file.toLowerCase(), t);
  return { projects, byId, tellFiles, tellDirs, families: catalog.families };
}

const GLUE_WORDS = new Set('a an the of for in on to by with using and my our'.split(' '));

/**
 * A description is a sentence, so a pattern's words must stand next to each other in it,
 * either as written ("Netflix clone") or with the last word first ("clone of Netflix").
 * Appearing somewhere in the sentence is not enough.
 */
function phraseMatches(pat, tokens) {
  // "text to image" must not match "image to text": a pattern that spells out a joining word is taken literally.
  const literal = pat.slots.some((alts) => alts.every((a) => GLUE_WORDS.has(a)));
  const seq = literal ? tokens : tokens.filter((t) => !GLUE_WORDS.has(t));
  const n = pat.size;
  const orders = literal ? [pat.slots] : [pat.slots, [pat.slots[n - 1], ...pat.slots.slice(0, n - 1)]];
  for (const slots of orders) {
    for (let i = 0; i + n <= seq.length; i++) {
      if (slots.every((alts, k) => alts.includes(seq[i + k]))) return true;
    }
  }
  return false;
}

function patternMatches(pat, raw, tokenSet, joined, sig, loose, tokens) {
  if (pat.regex) return !loose && pat.regex.test(raw);
  if (pat.exact) return !loose && pat.sig !== '' && pat.sig === sig;
  if (loose) return pat.size >= 2 && phraseMatches(pat, tokens);
  if (pat.slots.every((alts) => alts.some((a) => tokenSet.has(a)))) return true;
  if (pat.joined.length < 7) return false;
  // "StudyNotion" and "studynotion" should both match, so also look in the run-together name,
  // but only where a word starts ("machinelearning" must not match "elearning").
  for (let i = joined.text.indexOf(pat.joined); i >= 0; i = joined.text.indexOf(pat.joined, i + 1)) {
    if (joined.starts.has(i)) return true;
  }
  return false;
}

/**
 * Best catalogue match for a piece of text.
 * loose=true is for descriptions and topics: only multi-word patterns with the words close together,
 * no exact or joined matching, and no umbrella entries ("a management system").
 */
export function matchText(text, cat, loose = false) {
  const tokens = tokenize(text);
  if (!tokens.length) return null;
  const tokenSet = new Set(tokens);
  const starts = new Set();
  let offset = 0;
  for (const t of tokens) { starts.add(offset); offset += t.length; }
  const joined = { text: tokens.join(''), starts };
  const sig = significant(tokens).join(' ');
  const raw = String(text).toLowerCase();
  let best = null;
  for (const p of cat.projects) {
    if (loose && (p.generic || p.live)) continue;
    for (const pat of p.pats) {
      if (!patternMatches(pat, raw, tokenSet, joined, sig, loose, tokens)) continue;
      const score = p.rank * 1000 + pat.size * 10 + Math.min(9, pat.joined.length / 4) + (pat.exact ? 1 : 0);
      if (!best || score > best.score) best = { project: p, pattern: pat.src, score };
    }
  }
  return best;
}

/** True when a name is made only of tech words ("react-app", "python-project"). */
export function isGenericName(name) {
  return significant(tokenize(name)).length === 0;
}

/** Words to send to GitHub's name search for a repo that is not in the catalogue. */
export function nameQuery(name) {
  const words = String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^\d+$/.test(w) && !/^v\d+$/.test(w));
  return words.slice(0, 6).join(' ');
}

/* ------------------------------------------------------- file structure */

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'out', 'venv', '.venv', 'env',
  '__pycache__', '.idea', '.vscode', 'vendor', 'target', 'bin', 'obj', '.ipynb_checkpoints', 'coverage',
  'site-packages', 'bower_components', '.dvc', '.github', '.husky', 'migrations', 'lib64', '.gradle', 'pods',
  '.expo', '.cache', '.parcel-cache', '.turbo', '.vercel', 'staticfiles']);
const CODE_EXT = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'ipynb', 'java', 'kt', 'go', 'rb', 'php',
  'dart', 'c', 'cpp', 'h', 'hpp', 'cs', 'rs', 'vue', 'svelte', 'ejs', 'hbs', 'pug', 'html', 'css', 'scss', 'sql',
  'sol', 'yaml', 'yml', 'prisma']);
const DATA_EXT = new Set(['csv', 'tsv', 'xlsx', 'xls', 'pkl', 'pickle', 'joblib', 'h5', 'hdf5', 'keras', 'pt',
  'pth', 'onnx', 'tflite', 'sav', 'dat', 'data', 'weights', 'names', 'xml', 'txt']);
const ASSET_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'mp4', 'webm', 'mp3', 'lottie']);
const BORING_TXT = new Set(['requirements.txt', 'readme.txt', 'license.txt', 'robots.txt', 'notes.txt', 'todo.txt',
  'runtime.txt', 'output.txt', 'input.txt', 'log.txt', 'test.txt', 'data.txt', 'cmakelists.txt', 'pom.xml',
  'androidmanifest.xml', 'web.xml', 'strings.xml', 'colors.xml', 'styles.xml', 'activity_main.xml', 'sitemap.xml']);
const HASHY = /[0-9a-f]{8,}|\.[0-9a-z]{8}\.|\d{6,}|^(chunk|vendor)[-.]/;
// Files a framework creates for every new project, and stock model files that ship with a library.
// They say nothing about which project this is.
const SCAFFOLD = new RegExp('^(icon-app-|icon-\\d|icon-maskable|launchimage|ic_launcher|launch_background|launcher_icon|appicon|app_icon|logo192|logo512|favicon|' +
  'apple-touch-icon|apple-icon|android-chrome|android-icon|ms-icon|mstile|browserconfig|reportwebvitals|setuptests|' +
  'react-app-env|vite-env|generatedpluginregistrant|generated_plugin_registrant|appdelegate|mainactivity|' +
  'flutter_export_environment|runner-bridging-header|gradlew|mvnw|app-test|' +
  'haarcascade_|shape_predictor_|yolov\\d|coco\\.names|res10_300x300|mobilenet|dlib_)' +
  '|^(vite|react|next|vercel|globe|window|file|logo)\\.svg$|\\.(config|test|spec|stories|d)\\.[a-z]+$' +
  // Icons exported in a set of sizes: "icon-192x192.png", "splash-640x1136.png".
  '|\\d{2,4}x\\d{2,4}');
const GENERIC_STEMS = new Set(['__init__', 'manage', 'wsgi', 'asgi', 'settings', 'urls', 'admin', 'apps', 'models', 'views',
  'tests', 'forms', 'setup', 'main', 'index', 'app', 'server', 'utils', 'helpers', 'constants', 'config', 'types', 'style',
  'styles', 'script', 'scripts', 'package', 'package-lock', 'tsconfig', 'jsconfig', 'manifest', 'docker-compose', 'layout',
  'page', 'globals', 'home', 'header', 'footer', 'navbar', 'login', 'register', 'signup', 'about', 'contact', 'dashboard']);

/** Turn a list of file paths into the feature set used for fingerprinting. */
export function treeFeatures(paths) {
  const features = new Set();
  let files = 0;
  for (const raw of paths) {
    const path = raw.replace(/^\/+/, '');
    const parts = path.split('/');
    if (parts.some((seg, i) => i < parts.length - 1 && (SKIP_DIRS.has(seg.toLowerCase()) || seg.toLowerCase().endsWith('.egg-info')))) continue;
    const base = parts[parts.length - 1].toLowerCase();
    const dot = base.lastIndexOf('.');
    if (dot <= 0) continue;
    const ext = base.slice(dot + 1);
    const stem = base.slice(0, dot);
    if (noise(base, stem)) continue;
    if (CODE_EXT.has(ext)) { files++; if (!GENERIC_STEMS.has(stem)) features.add(stem); }
    else if (DATA_EXT.has(ext)) { if (!BORING_TXT.has(base)) features.add('data:' + base); }
    else if (ASSET_EXT.has(ext)) features.add('asset:' + base);
  }
  return { features, files };
}

const noise = (base, stem) => stem.length < 3 || HASHY.test(base) || base.includes('.min.') || SCAFFOLD.test(base);

/**
 * Would treeFeatures() still produce this feature today? Used to bring stored signatures
 * in line after the lists above change, without fetching anything again.
 */
export function keepsFeature(feature) {
  const kind = feature.startsWith('asset:') ? 'asset' : feature.startsWith('data:') ? 'data' : 'code';
  if (kind === 'code') return !noise(feature + '.js', feature) && !GENERIC_STEMS.has(feature);
  const base = feature.slice(kind.length + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 && !noise(base, base.slice(0, dot)) && !(kind === 'data' && BORING_TXT.has(base));
}

/** Dataset and model files that give a tutorial away. */
export function findTells(paths, cat) {
  const found = new Map();
  for (const raw of paths) {
    const parts = raw.replace(/^\/+/, '').toLowerCase().split('/');
    const base = parts[parts.length - 1];
    const t = cat.tellFiles.get(base);
    if (t && !found.has(t.project)) found.set(t.project, { ...t, path: raw.replace(/^\/+/, '') });
    for (let i = 0; i < parts.length - 1; i++) {
      const d = cat.tellDirs.get(parts[i]);
      if (d && !found.has(d.project)) found.set(d.project, { ...d, path: parts.slice(0, i + 1).join('/') + '/' });
    }
  }
  return [...found.values()];
}

/** Score a feature set against every signature. Returns best first. */
export function scoreSignatures(features, fingerprints) {
  const out = [];
  for (const sig of fingerprints.signatures || []) {
    let got = 0;
    const hits = [];
    for (const [f, w] of sig.features) if (features.has(f)) { got += w; hits.push(f); }
    out.push({ id: sig.id, score: sig.total ? got / sig.total : 0, hits, of: sig.features.length, typical: sig.code || 0 });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Number of code files among a feature set (assets and data files are not counted). */
export function codeCount(features) {
  let n = 0;
  for (const f of features) if (!f.includes(':')) n++;
  return n;
}

/**
 * What the file layout alone says about a repo. Shared by the scan and by scripts/check.mjs.
 *   level 'copy'      the layout is a known course project's
 *   level 'extended'  it is, but the repo has grown to several times the size of a typical copy
 *   level 'partial'   part of the layout matches
 * preferId: the project the repo's name points at, if any; its own signature wins a tie.
 */
export function judgeLayout(features, fingerprints, T, preferId = null) {
  const scores = scoreSignatures(features, fingerprints || {});
  let best = scores.length && scores[0].hits.length >= T.minHits ? scores[0] : null;
  const own = preferId ? scores.find((x) => x.id === preferId) : null;
  if (own && own.score >= T.copy && own.hits.length >= T.minHits) best = own;
  let level = null, grown = null;
  if (best && best.score >= T.copy) {
    level = 'copy';
    const code = codeCount(features);
    if (best.typical && code >= best.typical * T.extended && code - best.typical >= T.extendedBy) {
      level = 'extended';
      grown = { code, typical: best.typical, times: Math.round((code / best.typical) * 10) / 10 };
    }
  } else if (best && best.score >= T.partial) level = 'partial';
  return { best, level, grown, top: scores[0] || null };
}

export function featureLabel(f) {
  return f.startsWith('data:') ? f.slice(5) : f.startsWith('asset:') ? f.slice(6) : f;
}

/* ---------------------------------------------------------------- verdicts */

export const VERDICTS = {
  copy: { stamp: 'CERTIFIED TRUE COPY', short: 'True copy', counted: true },
  seen: { stamp: 'DUPLICATE', short: 'Duplicate', counted: true },
  partial: { stamp: 'LOOKS FAMILIAR', short: 'Familiar', counted: true },
  common: { stamp: 'COMMON NAME', short: 'Common name', counted: true },
  clear: { stamp: 'NO MATCH FOUND', short: 'No match', counted: true },
  fork: { stamp: 'FORK', short: 'Fork', counted: false },
  skip: { stamp: 'NOT COUNTED', short: 'Not counted', counted: false },
};

export const DEFAULT_THRESHOLDS = {
  copy: 0.55, partial: 0.32, minHits: 6,   // share of a signature's weight, and the fewest files that count as a match
  extended: 2, extendedBy: 15,             // "built on it": this many times a typical copy's code files, and this many more
  commonName: 300, cleanBelow: 0.2, wellKnown: 100,
};

/**
 * Classify one repository.
 *  repo:  { name, owner, description, topics, fork, size, ... } (GitHub's repo fields)
 *  tree:  array of file paths, or null when the listing could not be fetched
 *  ctx:   { cat, fingerprints, counts, thresholds }
 * The result may say needsLive=true: the caller should look up how many repos share the name,
 * then call applyLiveCount().
 */
export function classifyRepo(repo, tree, ctx) {
  const T = { ...DEFAULT_THRESHOLDS, ...(ctx.fingerprints && ctx.fingerprints.thresholds), ...(ctx.thresholds || {}) };
  const res = classify(repo, tree, ctx, T);
  // A repo with this many stars is the one being copied (a course's own repo, a well-known project), not a copy.
  res.stars = repo.stargazers_count || 0;
  if (res.stars >= T.wellKnown && (res.verdict === 'copy' || res.verdict === 'seen' || res.verdict === 'partial')) {
    res.matched = res.verdict;
    res.verdict = 'skip';
    res.needsLive = false;
    res.why = `${formatIN(res.stars)} stars: this is one that other people copy.`;
  } else if (res.stars >= T.wellKnown && res.verdict === 'clear' && res.needsLive) {
    // Known in its own right: how many other repos share its name says nothing.
    res.needsLive = false;
    res.countKind = null;
  }
  return res;
}

function classify(repo, tree, ctx, T) {
  const { cat, fingerprints, counts } = ctx;
  const res = {
    name: repo.name, full: repo.full_name || `${repo.owner}/${repo.name}`,
    verdict: 'clear', project: null, evidence: [], structure: null, count: null, countKind: null,
    needsLive: false, liveQuery: null, treeChecked: Array.isArray(tree), why: null,
  };

  if (repo.fork) {
    res.verdict = 'fork';
    res.why = 'A fork of someone else\'s repository.';
    return res;
  }

  let best = null, level = null, grown = null, tells = [], files = 0;
  const nm = matchText(repo.name, cat);
  if (Array.isArray(tree)) {
    const tf = treeFeatures(tree);
    files = tf.files;
    const layout = judgeLayout(tf.features, fingerprints, T, nm ? nm.project.id : null);
    ({ best, level, grown } = layout);
    tells = findTells(tree, cat);
    res.structure = best ? { id: best.id, score: best.score, hits: best.hits.slice(0, 14).map(featureLabel), hitCount: best.hits.length, of: best.of } : { id: null, score: layout.top ? layout.top.score : 0, hits: [], hitCount: 0, of: 0 };
  }

  const setProject = (p) => {
    res.project = p.id;
    if (p.live) { res.needsLive = true; res.liveQuery = nameQuery(repo.name); res.countKind = 'live'; }
    else if (p.nocount) { res.count = null; res.countKind = 'none'; }
    else { res.count = counts && counts[p.id] != null ? counts[p.id] : null; res.countKind = 'snapshot'; }
  };

  // 1. The file layout matches a known course project. This wins over everything, including the name.
  if (level === 'copy') {
    const p = cat.byId.get(best.id);
    res.verdict = 'copy';
    setProject(p);
    res.evidence.push({ type: 'structure', text: `${best.hits.length} of the ${best.of} files that mark ${p.title} are in this repo.` });
    if (!nm || nm.project.id !== p.id) {
      res.evidence.push({ type: 'renamed', text: p.template
        ? `The name says "${repo.name}", but the files follow the same template as ${p.title}.`
        : `The name says "${repo.name}", the files say ${p.title}.` });
    }
    return res;
  }
  // 1b. Same layout, but the repo has grown to several times the size of a copy: built on the course project.
  //     If it still carries the course's name, the name rule below deals with it.
  const grownNote = grown ? `This repo has about ${grown.times} times the code of a typical copy (${grown.code} code files against ${grown.typical}).` : '';
  if (level === 'extended' && !(nm && nm.project.id === best.id)) {
    const p = cat.byId.get(best.id);
    res.verdict = 'partial';
    res.builtOn = true;
    setProject(p);
    res.evidence.push({ type: 'structure', text: `${best.hits.length} of the ${best.of} files that mark ${p.title} are in this repo.` });
    res.evidence.push({ type: 'extended', text: `${grownNote} So the course project is only one part of this repo.` });
    return res;
  }

  const ownerLogin = String(repo.owner && repo.owner.login ? repo.owner.login : repo.owner || '').toLowerCase();
  const lname = repo.name.toLowerCase();
  if (lname === ownerLogin || lname === '.github') {
    res.verdict = 'skip'; res.why = 'Profile README.'; return res;
  }
  if (lname.endsWith('.github.io')) {
    res.verdict = 'skip'; res.project = 'portfolio'; res.why = cat.byId.get('portfolio').why;
    res.count = counts ? counts.portfolio ?? null : null; res.countKind = 'snapshot';
    return res;
  }

  // 2. Name is in the catalogue.
  if (nm && nm.project.kind !== 'exempt') {
    const p = nm.project;
    res.verdict = 'seen';
    setProject(p);
    res.evidence.push({ type: 'name', text: `The name matches ${p.title}.` });
    if (best && best.id === p.id && best.score >= T.partial) {
      res.evidence.push({ type: 'structure', text: `${best.hits.length} of its ${best.of} marker files are here too.` });
      if (level === 'extended') {
        res.builtOn = true;
        res.evidence.push({ type: 'extended', text: `${grownNote} You have built well past the course version, but the repo still carries the course's name. Rename it.` });
      }
    } else if (p.kind === 'course' && !p.weak && res.treeChecked && files >= 8 && (!best || best.id !== p.id || best.score < T.cleanBelow) && hasSignature(fingerprints, p.id)) {
      res.evidence.push({ type: 'own-build', text: 'The file layout does not match the course version, so this may be your own build under a famous name. Rename it.' });
    }
    for (const t of tells) if (t.project === p.id) res.evidence.push({ type: 'tell', text: `Contains ${t.path}: ${t.note}.` });
    return res;
  }

  // 3. A stock dataset or model file gives it away.
  if (tells.length && !(nm && nm.project.id === 'coursework')) {
    const t = tells[0];
    const p = cat.byId.get(t.project);
    res.verdict = 'seen';
    setProject(p);
    res.evidence.push({ type: 'tell', text: `Contains ${t.path}: ${t.note}.` });
    return res;
  }

  // 4. Portfolio, coursework, practice.
  if (nm && nm.project.kind === 'exempt') {
    res.verdict = 'skip'; res.project = nm.project.id; res.why = nm.project.why;
    if (nm.project.id === 'portfolio') { res.count = counts ? counts.portfolio ?? null : null; res.countKind = 'snapshot'; }
    return res;
  }

  // 5. The description, or one of the topics, names a known project.
  let dm = null, dmFrom = '';
  for (const [from, text] of [['description', repo.description || ''], ...(repo.topics || []).map((t) => ['topics', t])]) {
    const m = matchText(text, cat, true);
    if (m && m.project.kind !== 'exempt' && (!dm || m.score > dm.score)) { dm = m; dmFrom = from; }
  }
  if (dm) {
    const p = dm.project;
    res.verdict = 'seen';
    setProject(p);
    res.evidence.push({ type: 'description', text: dmFrom === 'topics'
      ? `The repo's own topics name it: ${p.title}.`
      : `The repo's own description names it: ${p.title}.` });
    return res;
  }

  // 6. Part of the layout matches a course project.
  if (level) {
    const p = cat.byId.get(best.id);
    res.verdict = 'partial';
    setProject(p);
    res.evidence.push({ type: 'structure', text: `${best.hits.length} of the ${best.of} files that mark ${p.title} are in this repo.` });
    return res;
  }

  if (!repo.size || (res.treeChecked && tree.length < 3)) {
    res.verdict = 'skip'; res.why = 'Empty or nearly empty.'; return res;
  }
  if (isGenericName(repo.name)) {
    res.verdict = 'skip'; res.why = 'The name is only tech words, so there is nothing to count.'; return res;
  }

  // 7. Not in the catalogue: ask GitHub how many repos share the name.
  res.verdict = 'clear';
  res.needsLive = true;
  res.liveQuery = nameQuery(repo.name);
  res.countKind = 'live';
  return res;
}

function hasSignature(fingerprints, id) {
  return !!(fingerprints && fingerprints.signatures && fingerprints.signatures.some((s) => s.id === id));
}

/** Fold a live "repos sharing this name" count into a result. */
export function applyLiveCount(res, count, thresholds) {
  const T = { ...DEFAULT_THRESHOLDS, ...(thresholds || {}) };
  res.needsLive = false;
  if (count == null) return res;
  res.count = Math.max(0, count - 1); // do not count the repo itself
  if (res.verdict === 'clear' && res.count >= T.commonName && (res.stars || 0) < T.wellKnown) {
    res.verdict = 'common';
    res.evidence.push({ type: 'name', text: `Not on our list, but ${formatIN(res.count)} other public repos have this name.` });
  }
  return res;
}

/** Totals for the bill. */
export function summarize(results) {
  const s = { total: results.length, counted: 0, copy: 0, seen: 0, partial: 0, common: 0, clear: 0, fork: 0, skip: 0, copies: 0, unchecked: 0 };
  for (const r of results) {
    s[r.verdict]++;
    if (VERDICTS[r.verdict].counted) {
      s.counted++;
      // A crowded name is not a copy, so only catalogue matches add to the copies in circulation.
      if ((r.verdict === 'copy' || r.verdict === 'seen' || r.verdict === 'partial') && r.count) s.copies += r.count;
      if (!r.treeChecked) s.unchecked++;
    }
  }
  s.seenBefore = s.copy + s.seen + s.partial;
  s.original = s.counted ? Math.round((s.clear / s.counted) * 100) : null;
  return s;
}

/**
 * Checks for the "original work" stamp on a single repo.
 * stats: { commits, firstCommit, lastCommit } (dates as ISO strings), may be null.
 */
export function verifyOriginal(res, repo, stats, thresholds) {
  const T = { ...DEFAULT_THRESHOLDS, ...(thresholds || {}) };
  const checks = [];
  checks.push({ id: 'fork', pass: !repo.fork, text: repo.fork ? 'This is a fork.' : 'Not a fork.' });
  // Profile READMEs, portfolios, coursework and empty repos are set aside, not judged: no stamp for those either way.
  const setAside = res.verdict === 'skip' && !res.matched;
  if (setAside) checks.push({ id: 'project', pass: false, text: `No stamp for this kind of repo. ${res.why || ''}`.trim() });
  const listed = !!res.project && res.verdict !== 'skip';
  checks.push({ id: 'list', pass: !listed, text: listed ? 'Its name or files match a project on our list.' : res.matched ? 'It matches a project on our list, but with this many stars it is the one being copied.' : 'Name and files are not on our list of known projects.' });
  const score = res.structure ? res.structure.score : null;
  checks.push({
    id: 'structure', pass: res.treeChecked && score < 0.3,
    text: !res.treeChecked ? 'The file listing could not be read, so the layout was not checked.'
      : `Closest course layout overlaps ${Math.round(score * 100)}% (must be under 30%).`,
  });
  if (stats && stats.commits != null) {
    const days = spanDays(stats.firstCommit, stats.lastCommit);
    checks.push({ id: 'commits', pass: stats.commits >= 10, text: `${formatIN(stats.commits)} commits (needs at least 10).` });
    checks.push({ id: 'span', pass: days >= 7, text: `Built over ${formatIN(days)} ${days === 1 ? 'day' : 'days'} (needs at least 7).` });
  } else {
    checks.push({ id: 'commits', pass: false, text: 'Commit history could not be read right now.' });
  }
  const live = res.countKind === 'live' && res.count != null;
  if (live) checks.push({ id: 'name', pass: res.count < T.commonName, text: `${formatIN(res.count)} other public ${res.count === 1 ? 'repo shares' : 'repos share'} the name (must be under ${formatIN(T.commonName)}).` });
  return { original: checks.every((c) => c.pass), checks };
}

export function spanDays(a, b) {
  if (!a || !b) return 0;
  return Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
}

/* --------------------------------------------------------------- utilities */

const IN = typeof Intl !== 'undefined' ? new Intl.NumberFormat('en-IN') : null;
/** 148221 -> "1,48,221" (Indian digit grouping). */
export function formatIN(n) {
  if (n == null || Number.isNaN(n)) return '-';
  return IN ? IN.format(n) : String(n);
}

const ADVICE_STOP = new Set('the and for with your you that this from not then than into its own every each one two real are was has have use show write keep make'.split(' '));
const adviceWords = (text) => new Set(String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
  .filter((w) => w.length > 2 && !ADVICE_STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')));

/**
 * A project's own tips followed by its family's fixes, without saying the same thing twice:
 * a family fix is dropped when most of its words are already in an earlier line.
 */
export function mergeAdvice(tips, fixes, max = 6) {
  const out = [], seen = [];
  for (const line of [...(tips || []), ...(fixes || [])]) {
    const words = adviceWords(line);
    const repeat = seen.some((prev) => {
      let shared = 0;
      for (const w of words) if (prev.has(w)) shared++;
      return shared / Math.max(1, Math.min(words.size, prev.size)) >= 0.5;
    });
    if (repeat) continue;
    out.push(line); seen.push(words);
    if (out.length >= max) break;
  }
  return out;
}

/** Small deterministic hash, used for barcodes and specimen data. */
export function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
