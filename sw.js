/*
 * Makes the app work without a network.
 *
 * - The app itself is stored on install, one cache per VERSION.
 * - JSON read while online is kept, so tests opened before still open.
 * - Recordings and page images come from the tests the user downloaded (js/offline.js);
 *   otherwise they go straight to the network and are not stored.
 */
const VERSION = '20261231e'; // same value as every `?v=` in index.html and js/
const APP_CACHE = `toeic-app-${VERSION}`;
const DATA_CACHE = 'toeic-data';
const SLOW_NETWORK_MS = 4000;

const MODULES = [
    'app', 'audio-player', 'ets-attempts', 'ets-library', 'html', 'hubs', 'offline',
    'player', 'question-bank', 'routes', 'sessions', 'storage', 'ui', 'units'
];
const APP_FILES = [
    './',
    'manifest.webmanifest',
    'assets/icon.svg',
    `css/app.css?v=${VERSION}`,
    ...MODULES.map(name => `js/${name}.js?v=${VERSION}`),
    'vendor/tailwind-3.4.17.js',
    'vendor/inter/inter.css',
    'vendor/inter/inter-latin.woff2',
    'vendor/inter/inter-latin-ext.woff2',
    'vendor/inter/inter-vietnamese.woff2',
    'vendor/fontawesome/css/fontawesome.min.css',
    'vendor/fontawesome/css/solid.min.css',
    'vendor/fontawesome/css/regular.min.css',
    'vendor/fontawesome/webfonts/fa-solid-900.woff2',
    'vendor/fontawesome/webfonts/fa-regular-400.woff2',
    'data/manifest.json',
    'data/practice-base.json'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP_CACHE);
        await cache.addAll(APP_FILES.map(path => new Request(path, { cache: 'no-cache' })));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith('toeic-app-') && name !== APP_CACHE).map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') event.respondWith(page(request));
    else if (url.pathname.endsWith('.json')) event.respondWith(freshJson(request));
    else event.respondWith(stored(request));
});

/** Every screen is the same document; the query only picks what it shows. */
async function page(request) {
    const fallback = await caches.match(new URL('./', self.registration.scope).href);
    return networkFirst(request, fallback);
}

async function freshJson(request) {
    const cache = await caches.open(DATA_CACHE);
    const fallback = await cache.match(request) ?? await caches.match(request);
    const response = await networkFirst(request, fallback);
    if (response.ok && response !== fallback) await cache.put(request, response.clone());
    return response;
}

/** Use the network, but do not keep someone with a poor connection waiting when a copy is at hand. */
async function networkFirst(request, fallback) {
    if (!fallback) return fetch(request);
    const tooSlow = new Promise(resolve => { setTimeout(() => resolve(fallback), SLOW_NETWORK_MS); });
    return Promise.race([fetch(request).catch(() => fallback), tooSlow]);
}

async function stored(request) {
    const match = await caches.match(request.url);
    if (!match) return fetch(request);
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
    return range ? partial(match, Number(range[1]), range[2]) : match;
}

/** Audio elements ask for byte ranges, which stored responses cannot answer by themselves. */
async function partial(response, start, endText) {
    const blob = await response.blob();
    const end = Math.min(endText === '' ? Infinity : Number(endText), blob.size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
    return new Response(blob.slice(start, end + 1), {
        status: 206,
        headers: {
            'Content-Type': response.headers.get('Content-Type'),
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${blob.size}`,
            'Accept-Ranges': 'bytes'
        }
    });
}
