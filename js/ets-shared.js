const LETTERS_4 = ['A', 'B', 'C', 'D'];
const LETTERS_3 = ['A', 'B', 'C'];
const ZOOM_PRESETS = [
    [100, 'Fit'],
    [150, '150%'],
    [175, '175%']
];

let wakeLockSentinel = null;
let wakeLockActiveAudio = null;

export function isMobileViewport() {
    return typeof window !== 'undefined' && window.innerWidth < 768;
}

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
 * Estimate ETS 2026 Reading page (1..28) for any question number 101..200.
 */
export function estimateRcPage(qNum) {
    if (qNum <= 108) return 1;
    if (qNum <= 119) return 2;
    if (qNum <= 130) return 3;
    if (qNum <= 146) return 4 + Math.floor((qNum - 131) / 4);
    return 8 + Math.min(20, Math.floor(((qNum - 147) * 20) / 53));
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

export function renderZoomButtons(currentZoom, dataAttr) {
    return ZOOM_PRESETS.map(([val, label]) => {
        const cls = currentZoom === val
            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300';
        return `<button ${dataAttr}="${val}" class="px-2 py-1 rounded-lg text-[11px] font-semibold ${cls}">${label}</button>`;
    }).join('');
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

export function renderCompactAudioDeck({ idPrefix, trackIdx, totalTracks, track, autoAdvance, playbackRate }) {
    return `
        <div class="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200/80 dark:border-slate-800">
            <audio id="${idPrefix}-audio" preload="none" src="${track.audio}" class="hidden"></audio>
            <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 min-w-0">
                    <button id="${idPrefix}-track-prev" class="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100" title="Track trước">
                        <i class="fa-solid fa-backward-step"></i>
                    </button>
                    <button id="${idPrefix}-track-play" class="h-8 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0">
                        <i class="fa-solid fa-play"></i> <span>Phát</span>
                    </button>
                    <button id="${idPrefix}-track-next" class="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100" title="Track tiếp">
                        <i class="fa-solid fa-forward-step"></i>
                    </button>
                    <span id="${idPrefix}-track-label" class="ml-0.5 text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        T${trackIdx + 1}/${totalTracks} • ${track.label} (P${track.part})
                    </span>
                </div>

                <div class="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:max-w-xs">
                    <input id="${idPrefix}-seek" type="range" min="0" max="100" value="0" aria-label="Tua audio" class="ets-audio-seek flex-1 h-1.5 accent-blue-600 cursor-pointer">
                    <span id="${idPrefix}-time" class="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">0:00/0:00</span>
                </div>

                <div class="flex items-center gap-2 text-[11px] sm:text-xs shrink-0">
                    <label class="flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium cursor-pointer select-none">
                        <input id="${idPrefix}-auto-next" type="checkbox" ${autoAdvance ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 focus:ring-blue-500">
                        <span>Tự qua</span>
                    </label>
                    <select id="${idPrefix}-speed" aria-label="Tốc độ audio" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        <option value="0.85" ${playbackRate === 0.85 ? 'selected' : ''}>0.85x</option>
                        <option value="1" ${playbackRate === 1 ? 'selected' : ''}>1.0x</option>
                        <option value="1.15" ${playbackRate === 1.15 ? 'selected' : ''}>1.15x</option>
                    </select>
                </div>
            </div>
        </div>
    `;
}

export function syncAudioDeckProgress(idPrefix, audioEl) {
    const seek = document.getElementById(`${idPrefix}-seek`);
    const timeEl = document.getElementById(`${idPrefix}-time`);
    if (!audioEl || !seek || !timeEl) return;

    const dur = Number.isFinite(audioEl.duration) ? audioEl.duration : 0;
    const cur = audioEl.currentTime || 0;
    seek.value = dur > 0 ? String(Math.round((cur / dur) * 1000)) : '0';
    seek.max = '1000';
    timeEl.textContent = `${formatAudioTime(cur)}/${formatAudioTime(dur)}`;
}

export function bindCompactAudioDeck({ idPrefix, controller, totalTracks, togglePlay }) {
    const audioEl = document.getElementById(`${idPrefix}-audio`);
    document.getElementById(`${idPrefix}-track-prev`)?.addEventListener('click', () => {
        controller.selectTrack(controller.currentTrackIdx - 1, true);
    });
    document.getElementById(`${idPrefix}-track-next`)?.addEventListener('click', () => {
        controller.selectTrack(controller.currentTrackIdx + 1, true);
    });
    document.getElementById(`${idPrefix}-track-play`)?.addEventListener('click', togglePlay);
    document.getElementById(`${idPrefix}-auto-next`)?.addEventListener('change', (e) => {
        controller.autoAdvance = e.target.checked;
    });
    document.getElementById(`${idPrefix}-speed`)?.addEventListener('change', (e) => {
        controller.playbackRate = parseFloat(e.target.value);
        if (audioEl) audioEl.playbackRate = controller.playbackRate;
    });

    const seek = document.getElementById(`${idPrefix}-seek`);
    seek?.addEventListener('input', () => {
        if (!audioEl || !Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
        audioEl.currentTime = (parseInt(seek.value, 10) / 1000) * audioEl.duration;
        syncAudioDeckProgress(idPrefix, audioEl);
    });

    if (!audioEl) return;
    audioEl.playbackRate = controller.playbackRate;
    audioEl.addEventListener('loadedmetadata', () => syncAudioDeckProgress(idPrefix, audioEl));
    audioEl.addEventListener('timeupdate', () => syncAudioDeckProgress(idPrefix, audioEl));
    audioEl.addEventListener('ended', () => {
        if (controller.autoAdvance && controller.currentTrackIdx + 1 < totalTracks) {
            controller.selectTrack(controller.currentTrackIdx + 1, true);
        } else {
            releaseWakeLock();
        }
    });
    audioEl.addEventListener('play', () => {
        requestWakeLock(audioEl);
        const btn = document.getElementById(`${idPrefix}-track-play`);
        const mob = document.getElementById(`${idPrefix}-mob-play`);
        if (btn) btn.innerHTML = '<i class="fa-solid fa-pause"></i> <span>Dừng</span>';
        if (mob) mob.innerHTML = '<i class="fa-solid fa-pause"></i> <span>Dừng</span>';
    });
    audioEl.addEventListener('pause', () => {
        releaseWakeLock();
        const btn = document.getElementById(`${idPrefix}-track-play`);
        const mob = document.getElementById(`${idPrefix}-mob-play`);
        if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Phát</span>';
        if (mob) mob.innerHTML = '<i class="fa-solid fa-play"></i> <span>Phát</span>';
    });
}

export function renderQuickFillMarkup({
    idPrefix,
    qNum,
    minQ,
    maxQ,
    chosen,
    correct,
    reveal,
    locked,
    lastFeedback,
    collapsed
}) {
    if (collapsed) {
        return `
            <div class="flex items-center justify-between px-3 py-1.5 bg-slate-50/95 dark:bg-slate-850/95 border-b border-slate-200/80 dark:border-slate-800">
                <span class="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Tô nhanh • Câu ${qNum}${chosen ? ` (${chosen})` : ''}
                </span>
                <button id="${idPrefix}-qf-toggle" class="px-2.5 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    Mở <i class="fa-solid fa-chevron-up ml-0.5"></i>
                </button>
            </div>
        `;
    }

    const letters = (qNum >= 7 && qNum <= 31) ? LETTERS_3 : LETTERS_4;
    const bubbles = letters.map(letter => {
        const isSelected = chosen === letter;
        const isRightAns = correct === letter;
        let cls = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200';
        if (reveal) {
            if (isRightAns) cls = 'border-emerald-600 bg-emerald-600 text-white';
            else if (isSelected) cls = 'border-rose-600 bg-rose-600 text-white';
        } else if (isSelected) {
            cls = 'border-blue-600 bg-blue-600 text-white';
        }
        return `<button data-qf-letter="${letter}" ${locked ? 'disabled' : ''} class="omr-bubble w-9 h-9 rounded-full border text-xs font-extrabold flex items-center justify-center disabled:opacity-60 ${cls}">${letter}</button>`;
    }).join('');

    const feedbackChip = lastFeedback
        ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${lastFeedback.isRight ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'}">${lastFeedback.q}${lastFeedback.isRight ? ' ✓' : `→${lastFeedback.correct}`}</span>`
        : '';

    return `
        <div class="px-2.5 py-1.5 bg-slate-50/95 dark:bg-slate-850/95 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-1.5">
            <div class="flex items-center gap-1 min-w-0">
                <button id="${idPrefix}-qf-prev" ${qNum <= minQ ? 'disabled' : ''} class="w-7 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold disabled:opacity-35" aria-label="Câu trước">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <span class="px-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 tabular-nums shrink-0">C.${qNum}</span>
                <button id="${idPrefix}-qf-next" ${qNum >= maxQ ? 'disabled' : ''} class="w-7 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold disabled:opacity-35" aria-label="Câu sau">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
                ${feedbackChip}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                ${bubbles}
                <button id="${idPrefix}-qf-toggle" class="w-7 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center" aria-label="Thu gọn thanh tô nhanh">
                    <i class="fa-solid fa-chevron-down text-xs"></i>
                </button>
            </div>
        </div>
    `;
}

export function bindQuickFillEvents({ idPrefix, minQ, maxQ, controller, onStep, onSelect }) {
    document.getElementById(`${idPrefix}-qf-toggle`)?.addEventListener('click', () => {
        controller.quickFillCollapsed = !controller.quickFillCollapsed;
        controller.renderQuickFillOnly();
    });
    document.getElementById(`${idPrefix}-qf-prev`)?.addEventListener('click', () => {
        if (controller.quickQ > minQ) onStep(-1);
    });
    document.getElementById(`${idPrefix}-qf-next`)?.addEventListener('click', () => {
        if (controller.quickQ < maxQ) onStep(1);
    });
    document.querySelectorAll(`#${idPrefix}-qf-bar [data-qf-letter]`).forEach(btn => {
        btn.addEventListener('click', () => onSelect(btn.dataset.qfLetter));
    });
}
