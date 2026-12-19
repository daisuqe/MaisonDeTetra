// Maison de Tetra オフライン対応（Service Worker）。ヘルプのオフラインモードをオンにしたときだけ登録される
// ・最初に、ゲームに要るファイルを端末に保存する
// ・読み込みは「ネット優先」：つながれば毎回最新を取って保存し直し、取れないときだけ保存した版を返す
// ・?v= などが付いていても保存した版を見つけられるようにする（ignoreSearch）
// ・ほかのサイトへの通信は扱わない
const CACHE = 'maisondetetra-v4';
const FILES = ['./', 'index.html', 'ebgaramond.woff2', 'title.png', 'favicon.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // 名前の違う古い保存は消す（このゲームのものだけ。前の名前 tanbonota- のものも）
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => (k.startsWith('maisondetetra-') || k.startsWith('tanbonota-')) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const isPage = req.mode === 'navigate';
  e.respondWith(fetch(req, { cache: 'no-cache' })
    .then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(isPage ? 'index.html' : req, copy));
      }
      return res;
    })
    .catch(() => caches.match(isPage ? 'index.html' : req, { ignoreSearch: true })
      .then(hit => hit || (isPage ? caches.match('./') : undefined))
      .then(hit => hit || Response.error())));
});
