#!/usr/bin/env node
// Packs the whole site into one HTML file with the data inside it.
//
//   node scripts/bundle.mjs            dist/clonecount.html: open it by double-clicking, scans live
//   node scripts/bundle.mjs --demo     dist/preview.html: for sandboxes with no network access.
//                                      No calls to GitHub; only the specimen customer works.
//   node scripts/bundle.mjs --out some/file.html
//
// The site itself needs no build step. This is only for places where fetch() of the data files
// is not possible (a file opened from disk, an embedded preview).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readJSON, args, ROOT } from './lib.mjs';

const { flag, value } = args();
const demo = flag('demo');
const out = value('out') || join('dist', demo ? 'preview.html' : 'clonecount.html');
const read = (rel) => readFile(join(ROOT, rel), 'utf8');

/** Turn an ES module into a function that returns its exports. Handles only the forms this repo uses. */
function wrapModule(name, src) {
  const names = [];
  let code = src.replace(/^import\s*\{([^}]+)\}\s*from\s*'\.\/([\w-]+)\.js';?[ \t]*$/gm, (_, list, mod) => {
    const parts = list.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': '));
    return `const { ${parts.join(', ')} } = __cc.${mod};`;
  });
  code = code.replace(/^export\s+((?:async\s+)?function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, id) => { names.push(id); return `${kw} ${id}`; });
  code = code.replace(/^export\s*\{([^}]+)\};?[ \t]*$/gm, (_, list) => { for (const s of list.split(',')) if (s.trim()) names.push(s.trim()); return ''; });
  if (/^(import|export)\s/m.test(code)) throw new Error(`${name}.js uses an import or export form the bundler does not handle`);
  if (/<\/script/i.test(code)) throw new Error(`${name}.js contains "</script", which cannot be inlined`);
  return `__cc.${name} = (function () {\n'use strict';\n${code}\nreturn { ${names.join(', ')} };\n})();`;
}

const html = await read('index.html');
const page = html.match(/<!--page-->([\s\S]*?)<!--\/page-->/);
const fonts = html.match(/<link href="https:\/\/fonts\.googleapis\.com[^>]+>/);
if (!page || !fonts) throw new Error('index.html is missing the <!--page--> markers or the fonts link');

const css = await read('assets/styles.css');
if (/<\/style/i.test(css)) throw new Error('styles.css contains "</style"');

const data = { demo };
for (const n of ['catalog', 'counts', 'fingerprints', 'ideas', 'specimen', 'accuracy']) data[n] = await readJSON(`data/${n}.json`);
if (!data.catalog || !data.fingerprints || !data.specimen) throw new Error('Data files are missing: run "npm run refresh:all" and "node scripts/specimen.mjs" first');
// "<" is escaped so the data cannot close the script tag; the two Unicode line separators are escaped for old parsers.
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
const dataJS = JSON.stringify(data).replace(/</g, '\\u003c').split(LS).join('\\u2028').split(PS).join('\\u2029');

const modules = [];
for (const name of ['engine', 'github', 'stamp', 'app']) modules.push(wrapModule(name, await read(`assets/${name}.js`)));

const body = [
  fonts[0],
  `<style>\n${css}\n</style>`,
  page[1].trim(),
  `<script>window.CLONECOUNT_DATA = ${dataJS};</script>`,
  `<script>\n(function () {\nconst __cc = {};\n${modules.join('\n')}\n})();\n</script>`,
].join('\n');

const doc = demo
  // A fragment: the host page supplies <html>, <head> and <body>.
  ? `<title>CloneCount Preview</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n${body}\n`
  : `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<title>CloneCount</title>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

await mkdir(dirname(join(ROOT, out)), { recursive: true });
await writeFile(join(ROOT, out), doc);
console.log(`Wrote ${out} (${Math.round(doc.length / 1024)} KB, ${demo ? 'demo mode' : 'live'})`);
