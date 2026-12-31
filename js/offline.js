const CACHE_PREFIX = 'toeic-test-';
const PARALLEL = 4;

/**
 * Tests kept on the device, for studying without a network. Each one has its own cache, read by
 * the service worker (sw.js); `downloads` holds the ones being fetched right now.
 */
export class OfflineTests {
    constructor({ library, onChange }) {
        this.library = library;
        this.onChange = onChange;
        this.saved = new Set();
        this.downloads = new Map(); // testNum -> { done, total, abort }
    }

    get isSupported() {
        return 'serviceWorker' in navigator && 'caches' in window;
    }

    /** Local servers are left alone, so edits show up without changing the version. */
    async start() {
        if (!this.isSupported) return;
        if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
            navigator.serviceWorker.register('sw.js').catch(console.error);
        }
        const names = (await caches.keys()).filter(name => name.startsWith(CACHE_PREFIX));
        await Promise.all(names.map(async (name) => {
            const cache = await caches.open(name);
            if (await cache.match(doneMarker(name))) this.saved.add(Number(name.slice(CACHE_PREFIX.length)));
        }));
        this.onChange();
    }

    async download(testNum) {
        const name = CACHE_PREFIX + testNum;
        const controller = new AbortController();
        const progress = { done: 0, total: 0, abort: () => controller.abort() };
        this.downloads.set(testNum, progress);
        this.onChange();
        // Ask the browser not to clear this under storage pressure; it may decline.
        navigator.storage?.persist?.();
        try {
            const files = await this.library.files(testNum);
            progress.total = files.length;
            const cache = await caches.open(name);
            const queue = [...files];
            await Promise.all(Array.from({ length: PARALLEL }, async () => {
                while (queue.length > 0) {
                    const path = queue.shift();
                    // Files of an interrupted download are still there, so it continues from where it stopped.
                    if (!await cache.match(path)) {
                        const response = await fetch(path, { signal: controller.signal });
                        if (!response.ok) throw new Error(`${path}: ${response.status}`);
                        await cache.put(path, response);
                    }
                    controller.signal.throwIfAborted();
                    progress.done++;
                    this.onChange();
                }
            }));
            await cache.put(doneMarker(name), new Response());
            this.saved.add(testNum);
        } finally {
            controller.abort();
            this.downloads.delete(testNum);
            this.onChange();
        }
    }

    async remove(testNum) {
        await caches.delete(CACHE_PREFIX + testNum);
        this.saved.delete(testNum);
        this.onChange();
    }
}

function doneMarker(name) {
    return `./${name}-complete`;
}
