/* Keeps the page usable with no connection. The network goes first, so an update shows at once;
   the saved copy steps in when there is no answer within WAIT ms.
   Other sites under the same github.io address share this cache storage: touch only names with PRE. */
const PRE = 'wca-incident-log-', NAME = PRE + '1', WAIT = 3000;
const HOME = new URL('./', self.location).href, REGS = new URL('regs.json', HOME).href;
const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(no, ms, new Error('slow')))]);
const saved = async url => (await caches.open(NAME)).match(url, { ignoreVary: true });

async function fresh(url) {
  const r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(20000) });
  if (r.ok && !r.redirected) await (await caches.open(NAME)).put(url, r.clone());
  return r;
}

/* The style sheets that the page links to, and the fonts in them. The page works without them. */
async function styles() {
  const html = await (await saved(HOME)).text();
  const get = async url => (await saved(url)) || fresh(url);
  await Promise.allSettled([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(async ([, href]) => {
    const css = await (await get(href)).clone().text();
    await Promise.allSettled([...css.matchAll(/url\(\s*["']?([^"')]+)/g)].filter(m => !m[1].startsWith('data:')).map(m => get(new URL(m[1], href).href)));
  }));
}

self.addEventListener('install', e => e.waitUntil((async () => {
  for (const r of await Promise.all([fresh(HOME), fresh(REGS)])) if (!r.ok) throw new Error('HTTP ' + r.status);
  await inTime(styles(), 15000).catch(() => {});
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PRE) && k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const { request } = e, url = request.url.split(/[?#]/)[0];
  if (request.method !== 'GET') return;
  const core = url === HOME || url === HOME + 'index.html' ? HOME : url === REGS ? REGS : '';
  if (core) {
    const net = fresh(core);
    e.waitUntil(net.then(() => core === HOME && styles()).catch(() => {}));
    e.respondWith((async () => {
      const old = await saved(core);
      if (!old) return net;
      try { const r = await inTime(net, WAIT); return r.ok && !r.redirected ? r : old; } catch { return old; }
    })());
  } else if (['style', 'font'].includes(request.destination)) {
    e.respondWith((async () => (await saved(request.url)) || fresh(request.url))());
  }
});
