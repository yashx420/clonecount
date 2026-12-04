// CloneCount GitHub client. Works in the browser and in Node 18+ (global fetch).
// Uses only GitHub's public REST API and jsDelivr's public file-listing API.
// Search has its own allowance (10 a minute without a token) that refills every minute,
// so the scan lists repos through search and reads file listings from jsDelivr,
// and leaves the scarcer 60-an-hour "core" allowance for commit history.

const API = 'https://api.github.com';
const JSD = 'https://data.jsdelivr.com/v1/packages/gh';

export class GitHubError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'GitHubError';
    this.kind = kind; // 'rate' | 'notfound' | 'network' | 'http'
    Object.assign(this, extra);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient(opts = {}) {
  const doFetch = opts.fetch || globalThis.fetch.bind(globalThis);
  const onRate = opts.onRate || (() => {});
  const onWait = opts.onWait || (() => {});
  let token = opts.token || '';
  const rate = { search: null, core: null };

  async function gh(path, { bucket = 'core', raw = false } = {}) {
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await doFetch(API + path, { headers });
    } catch (err) {
      throw new GitHubError('network', 'Could not reach GitHub.', { cause: err });
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    const reset = res.headers.get('x-ratelimit-reset');
    if (remaining != null) {
      rate[bucket] = { remaining: Number(remaining), reset: Number(reset) * 1000, limit: Number(res.headers.get('x-ratelimit-limit')) };
      onRate(bucket, rate[bucket]);
    }
    if (res.status === 403 || res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after')) || 0;
      if (remaining === '0' || retryAfter || res.status === 429) {
        const resetAt = retryAfter ? Date.now() + retryAfter * 1000 : (Number(reset) * 1000 || Date.now() + 60000);
        throw new GitHubError('rate', 'GitHub rate limit reached.', { bucket, resetAt });
      }
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch { /* ignore */ }
      if (/rate limit|abuse|secondary/i.test(msg)) throw new GitHubError('rate', msg, { bucket, resetAt: Date.now() + 60000 });
      throw new GitHubError('http', msg || 'GitHub refused the request.', { status: 403 });
    }
    if (res.status === 404 || res.status === 422) throw new GitHubError('notfound', 'Not found on GitHub.', { status: res.status });
    if (res.status === 409) return raw ? res : null; // empty repository
    if (!res.ok) throw new GitHubError('http', `GitHub answered ${res.status}.`, { status: res.status });
    return raw ? res : res.json();
  }

  /** Wait for the search allowance if it is used up, up to maxWaitMs. */
  async function searchSlot(maxWaitMs) {
    const r = rate.search;
    if (r && r.remaining <= 0) {
      const wait = r.reset - Date.now() + 1200;
      if (wait > 0) {
        if (wait > maxWaitMs) throw new GitHubError('rate', 'GitHub search allowance used up.', { bucket: 'search', resetAt: r.reset });
        onWait(wait);
        await sleep(wait);
      }
    }
  }

  async function search(q, { sort, order, perPage = 1, page = 1, maxWaitMs = 0 } = {}) {
    await searchSlot(maxWaitMs);
    const qs = new URLSearchParams({ q, per_page: String(perPage), page: String(page) });
    if (sort) { qs.set('sort', sort); qs.set('order', order || 'desc'); }
    return gh(`/search/repositories?${qs}`, { bucket: 'search' });
  }

  /** How many public repos have these words in their name. */
  async function countByName(words, o = {}) {
    const d = await search(`${words} in:name`, { perPage: 1, ...o });
    return d.total_count;
  }

  /** All public repos of a user or organisation, forks included, newest push first (max 300). */
  async function listRepos(login, o = {}) {
    const all = [];
    try {
      for (let page = 1; page <= 3; page++) {
        const d = await search(`user:${login} fork:true`, { sort: 'updated', perPage: 100, page, ...o });
        all.push(...d.items);
        if (all.length >= d.total_count || d.items.length < 100) break;
      }
      return all;
    } catch (err) {
      if (err.kind !== 'rate' || all.length) { if (all.length) return all; throw err; }
      // Search allowance is gone: fall back to the core API.
      const out = [];
      try {
        for (let page = 1; page <= 3; page++) {
          const d = await gh(`/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed&page=${page}`);
          out.push(...d);
          if (d.length < 100) break;
        }
      } catch (err2) {
        if (out.length) return out;
        // Both allowances are used up. Search refills within a minute, so report that wait, not the hourly one.
        throw err2.kind === 'rate' ? err : err2;
      }
      return out;
    }
  }

  /** One repository's details. */
  async function getRepo(full, o = {}) {
    try {
      const d = await search(`repo:${full} fork:true`, { perPage: 1, ...o });
      if (d.items && d.items[0]) return d.items[0];
    } catch (err) {
      if (err.kind !== 'rate' && err.kind !== 'notfound') throw err;
    }
    return gh(`/repos/${full}`);
  }

  /**
   * File paths of a repo at a branch.
   * Tries jsDelivr first (costs nothing against GitHub's limits), then GitHub's tree API.
   * Returns { paths, via } or { paths: null, reason }.
   */
  async function fetchTree(full, branch, { stamp = '', allowApi = true } = {}) {
    let reason = 'unavailable';
    try {
      const url = `${JSD}/${full}@${encodeURIComponent(branch)}?structure=flat${stamp ? `&v=${encodeURIComponent(stamp)}` : ''}`;
      const res = await doFetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d.files)) return { paths: d.files.map((f) => f.name.replace(/^\//, '')), via: 'jsdelivr' };
      } else if (res.status === 403) reason = 'too-big';
      else if (res.status === 404) reason = 'no-branch';
    } catch { reason = 'network'; }
    if (allowApi && (!rate.core || rate.core.remaining > 6)) {
      try {
        const d = await gh(`/repos/${full}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
        if (d && Array.isArray(d.tree)) return { paths: d.tree.filter((n) => n.type === 'blob').map((n) => n.path), via: 'github', truncated: !!d.truncated };
      } catch (err) {
        if (err.kind === 'rate') reason = 'rate';
      }
    }
    return { paths: null, reason };
  }

  /** Commit count plus first and last commit dates. Two core calls. */
  async function commitStats(full, branch) {
    const first = await gh(`/repos/${full}/commits?per_page=1&sha=${encodeURIComponent(branch)}`, { raw: true });
    if (!first || first.status === 409) return { commits: 0, firstCommit: null, lastCommit: null };
    const newest = await first.json();
    const link = first.headers.get('link') || '';
    const m = link.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
    const commits = m ? Number(m[1]) : newest.length;
    const dateOf = (c) => c && c.commit && (c.commit.author?.date || c.commit.committer?.date);
    let firstCommit = dateOf(newest[0]);
    if (commits > 1) {
      const last = await gh(`/repos/${full}/commits?per_page=1&sha=${encodeURIComponent(branch)}&page=${commits}`);
      firstCommit = dateOf(last[0]) || firstCommit;
    }
    return { commits, firstCommit, lastCommit: dateOf(newest[0]) };
  }

  return {
    search, countByName, listRepos, getRepo, fetchTree, commitStats,
    rate: () => ({ ...rate }),
    setToken: (t) => { token = t || ''; },
    hasToken: () => !!token,
  };
}

/** Run async jobs with a concurrency cap; results keep input order. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
