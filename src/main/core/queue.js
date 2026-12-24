// File unique des requêtes Riot : 20 req/1 s ET 100 req/2 min, 429 → Retry-After, 401/403 → arrêt.
// fetchFn et now/sleep sont remplaçables.

class KeyRejectedError extends Error {
  constructor(status) { super(`Clé API refusée (${status})`); this.status = status; }
}
class NotFoundError extends Error {
  constructor(url) { super('Introuvable'); this.status = 404; this.url = url; }
}

function createRiotQueue({ fetchFn = fetch, getKey, windows = [[20, 1000], [100, 120000]], now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onStop } = {}) {
  const sent = []; // horodatages des requêtes envoyées
  let chain = Promise.resolve();
  let pausedUntil = 0;
  let stopped = false;

  async function waitForSlot() {
    for (;;) {
      const t = now();
      if (t < pausedUntil) { await sleep(pausedUntil - t); continue; }
      let wait = 0;
      for (const [max, ms] of windows) {
        const inWindow = sent.filter((s) => s > t - ms);
        if (inWindow.length >= max) wait = Math.max(wait, inWindow[inWindow.length - max] + ms - t + 1);
      }
      if (!wait) break;
      await sleep(wait);
    }
    const longest = Math.max(...windows.map((w) => w[1]));
    while (sent.length && sent[0] <= now() - longest) sent.shift();
    sent.push(now());
  }

  async function run(url) {
    let tries429 = 0;
    let tries5xx = 0;
    for (;;) {
      if (stopped) throw new KeyRejectedError('arrêt');
      const key = getKey();
      if (!key) { stopped = true; onStop?.('absente'); throw new KeyRejectedError('absente'); }
      await waitForSlot();
      const res = await fetchFn(url, { headers: { 'X-Riot-Token': key } });
      if (res.ok) return res.json();
      if (res.status === 401 || res.status === 403) {
        stopped = true;
        onStop?.(res.status);
        throw new KeyRejectedError(res.status);
      }
      if (res.status === 404) throw new NotFoundError(url);
      if (res.status === 429 && tries429++ < 3) {
        const s = Number(res.headers.get?.('Retry-After')) || 10;
        pausedUntil = now() + s * 1000;
        continue;
      }
      if (res.status >= 500 && tries5xx < 3) { await sleep(1000 * 2 ** tries5xx++); continue; }
      throw new Error(`Riot ${res.status} sur ${url.replace(/\?.*/, '')}`);
    }
  }

  return {
    /** Les requêtes s'exécutent une à une, dans l'ordre. */
    get(url) {
      const p = chain.then(() => run(url));
      chain = p.catch(() => {});
      return p;
    },
    resume() { stopped = false; },
    get stopped() { return stopped; },
  };
}

module.exports = { createRiotQueue, KeyRejectedError, NotFoundError };
