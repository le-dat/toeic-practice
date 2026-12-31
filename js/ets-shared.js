let wakeLockSentinel = null;
let wakeLockActiveAudio = null;

export async function requestWakeLock(audioEl = null) {
    wakeLockActiveAudio = audioEl;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (wakeLockSentinel) return;
    try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
        });
    } catch {
        // Wake Lock may be unavailable or denied in background/non-secure contexts.
    }
}

export async function releaseWakeLock() {
    wakeLockActiveAudio = null;
    if (!wakeLockSentinel) return;
    try {
        await wakeLockSentinel.release();
    } catch {}
    wakeLockSentinel = null;
}

if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && wakeLockActiveAudio && !wakeLockActiveAudio.paused) {
            requestWakeLock(wakeLockActiveAudio);
        }
    });
}

export function formatAudioTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Let a click anywhere on an OMR row open its question while a text view is shown.
 * Clicks on the row's buttons, or in the gaps between bubbles, are left alone.
 */
export function bindOmrRows(listEl, { isTextView, onOpen }) {
    listEl.querySelectorAll('[data-omr-row]').forEach(row => {
        row.addEventListener('click', (e) => {
            if (!isTextView() || e.target.closest('button, [data-omr-bubbles]')) return;
            onOpen(Number(row.dataset.omrRow));
        });
    });
}

/**
 * Enable mobile swipe page-turn (at Fit 100%) and double-tap zoom (100% <-> 150%) on image stage.
 */
export function bindDocStageGestures({ stageEl, getZoom, onSetZoom, onStepPage }) {
    if (!stageEl || stageEl.dataset.gesturesBound === '1') return;
    stageEl.dataset.gesturesBound = '1';

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let multiTouch = false;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    stageEl.addEventListener('touchstart', (e) => {
        if (e.touches.length > 1) {
            multiTouch = true;
            return;
        }
        multiTouch = false;
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        startTime = Date.now();
    }, { passive: true });

    stageEl.addEventListener('touchend', (e) => {
        if (multiTouch || e.changedTouches.length !== 1) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        const elapsed = Date.now() - startTime;

        // While pinch-zoomed, a one-finger drag pans the page instead of turning it.
        if (window.visualViewport.scale > 1.05) return;

        if (getZoom() === 100 && Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && elapsed < 500) {
            lastTapTime = 0;
            onStepPage(dx < 0 ? 1 : -1);
            return;
        }

        if (Math.hypot(dx, dy) < 18 && elapsed < 300) {
            const now = Date.now();
            if (now - lastTapTime < 280 && Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 42) {
                lastTapTime = 0;
                onSetZoom(getZoom() === 100 ? 150 : 100);
                return;
            }
            lastTapTime = now;
            lastTapX = t.clientX;
            lastTapY = t.clientY;
        }
    }, { passive: true });
}
