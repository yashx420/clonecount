// Shared helpers for the Node scripts. No dependencies.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, mapLimit } from '../assets/github.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = join(ROOT, '.cache');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function readJSON(rel, fallback = null) {
  const p = join(ROOT, rel);
  if (!existsSync(p)) return fallback;
  return JSON.parse(await readFile(p, 'utf8'));
}

export async function writeJSON(rel, data, pretty = true) {
  const p = join(ROOT, rel);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, (pretty ? JSON.stringify(data, null, 1) : JSON.stringify(data)) + '\n');
}

export function args() {
  const a = process.argv.slice(2);
  const flag = (name) => a.includes(`--${name}`);
  const value = (name) => { const i = a.indexOf(`--${name}`); return i >= 0 ? a[i + 1] : null; };
  return { flag, value };
}

/** A GitHub client that paces searches to the allowance GitHub reports. */
export function pacedClient() {
  const client = createClient({ token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '' });
  let last = 0;
  async function pace() {
    const lim = client.rate().search?.limit || 10;
    const gap = Math.ceil(60000 / lim) + 250;
    const wait = last + gap - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
  }
  async function search(q, o = {}) {
    for (let attempt = 0; ; attempt++) {
      await pace();
      try { return await client.search(q, { maxWaitMs: 90000, ...o }); }
      catch (err) {
        if (err.kind === 'notfound') return { total_count: 0, items: [] };
        if (attempt >= 4) throw err;
        const wait = err.kind === 'rate' ? Math.max(5000, (err.resetAt || 0) - Date.now() + 1500) : 4000 * (attempt + 1);
        console.error(`  (${err.kind || 'error'}: waiting ${Math.round(wait / 1000)}s)`);
        await sleep(Math.min(wait, 120000));
      }
    }
  }
  return { ...client, search, countByName: async (w) => (await search(`${w} in:name`, { perPage: 1 })).total_count };
}

/** File listing for a repo, cached on disk so repeated runs are cheap. */
export async function cachedTree(client, repo) {
  const file = join(CACHE, 'trees', `${repo.full_name.replace('/', '__')}.json`);
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  let out;
  for (let attempt = 0; attempt < 3; attempt++) {
    out = await client.fetchTree(repo.full_name, repo.default_branch, { stamp: repo.pushed_at, allowApi: !!process.env.GITHUB_TOKEN });
    if (out.paths || out.reason !== 'network') break;
    await sleep(1500 * (attempt + 1));
  }
  if (out.paths || out.reason !== 'network') {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(out));
  }
  return out;
}

export function slim(r) {
  return { full_name: r.full_name, name: r.name, owner: r.owner.login, default_branch: r.default_branch, size: r.size, stars: r.stargazers_count, fork: r.fork, pushed_at: r.pushed_at, description: r.description || '' };
}

export { mapLimit };
