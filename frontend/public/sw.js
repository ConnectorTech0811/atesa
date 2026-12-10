/* Service worker do app ATESA no navegador (modo offline).
 *
 * - Guarda a "casca" do app (index.html + JS/CSS do build) para que a página abra sem internet.
 * - Navegação: tenta a rede primeiro; sem rede (ou rede travada) usa o index.html salvo.
 * - /assets/*: arquivos com hash no nome, servidos do cache e salvos na primeira vez.
 * - /api/* e /videos/* nunca passam pelo cache (dados ficam a cargo do próprio app).
 *
 * VERSAO e PRECACHE são preenchidos no build (plugin "atesa-sw" do vite.config.ts).
 */
const VERSAO = '__ATESA_SW_VERSAO__';
const PRECACHE = self.__ATESA_PRECACHE || [];
const PREFIXO_CACHE = 'atesa-app-';
const CACHE = PREFIXO_CACHE + VERSAO;
const INDEX = '/index.html';
const ESPERA_REDE_MS = 5000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Um arquivo que falhe não impede os demais de ficarem salvos
    await Promise.all([INDEX, ...PRECACHE].map((url) =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes
      .filter((n) => n.startsWith(PREFIXO_CACHE) && n !== CACHE)
      .map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

function comTempoLimite(promessa, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('tempo esgotado')), ms);
    promessa.then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function navegacao(request) {
  const cache = await caches.open(CACHE);
  const salvo = await cache.match(INDEX, { ignoreVary: true });
  const daRede = fetch(request).then((resp) => {
    const tipo = resp.headers.get('content-type') || '';
    if (resp.ok && tipo.includes('text/html')) cache.put(INDEX, resp.clone()).catch(() => undefined);
    return resp;
  });
  try {
    // Com cópia salva, não deixa o cooperado esperando uma rede ruim indefinidamente
    return salvo ? await comTempoLimite(daRede, ESPERA_REDE_MS) : await daRede;
  } catch (e) {
    if (salvo) return salvo;
    throw e;
  }
}

async function primeiroCache(request) {
  const cache = await caches.open(CACHE);
  const salvo = await cache.match(request, { ignoreVary: true });
  if (salvo) return salvo;
  const resp = await fetch(request);
  if (resp.ok) cache.put(request, resp.clone()).catch(() => undefined);
  return resp;
}

async function cacheAtualizandoNaRede(request) {
  const cache = await caches.open(CACHE);
  const salvo = await cache.match(request, { ignoreVary: true });
  const daRede = fetch(request).then((resp) => {
    if (resp.ok) cache.put(request, resp.clone()).catch(() => undefined);
    return resp;
  });
  if (salvo) {
    daRede.catch(() => undefined);
    return salvo;
  }
  return daRede;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/videos/')) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(navegacao(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(primeiroCache(request));
    return;
  }
  if (/\.(png|svg|ico|jpg|jpeg|webp|json|css|js|woff2?)$/i.test(url.pathname)) {
    event.respondWith(cacheAtualizandoNaRede(request));
  }
});
