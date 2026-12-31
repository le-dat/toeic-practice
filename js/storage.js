const STORAGE_KEY = 'toeic_master_2026_v4';
const LEGACY_STORAGE_KEY = 'toeic_master_2026_v3';
const THEME_KEY = 'toeic_theme';

export function createDefaultStore() {
    return {
        version: 4,
        history: {},
        etsRc: {},
        etsLc: {},
        etsFull: {},
        etsPractice: {},
        mini: null,
        review: null,
        recent: [],
        flagged: []
    };
}

/**
 * Older saves kept exam and question-by-question practice in one record, told apart by `mode`,
 * and created that record as soon as a test was opened. Split them, and only keep an exam
 * running when it has answers.
 */
function migrateAttempts(store) {
    for (const bucket of [store.etsLc, store.etsRc, store.etsFull]) {
        for (const [id, saved] of Object.entries(bucket)) {
            const { mode, lastPage, lastTrackIdx, ...attempt } = saved;
            const hasAnswers = Object.keys(attempt.answers || {}).length > 0;
            if (mode === 'practice' && !attempt.submitted) {
                if (hasAnswers) store.etsPractice[id] ??= { started: true, submitted: false, answers: attempt.answers };
                bucket[id] = { ...attempt, started: false, answers: {}, elapsedSeconds: 0 };
            } else {
                bucket[id] = { ...attempt, started: attempt.started ?? hasAnswers };
            }
        }
    }
    return store;
}

function normalizeStore(saved) {
    const store = createDefaultStore();
    for (const key of ['history', 'etsRc', 'etsLc', 'etsFull', 'etsPractice', 'mini', 'review']) {
        if (saved?.[key] && typeof saved[key] === 'object') store[key] = saved[key];
    }
    for (const key of ['recent', 'flagged']) {
        if (Array.isArray(saved?.[key])) store[key] = saved[key];
    }
    return migrateAttempts(store);
}

export function loadStore() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return normalizeStore(JSON.parse(raw));

        const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacyRaw) {
            const migrated = normalizeStore({ history: JSON.parse(legacyRaw)?.history });
            saveStore(migrated);
            return migrated;
        }
    } catch (err) {
        console.warn('Could not load saved store:', err);
    }
    return createDefaultStore();
}

export function saveStore(store) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
        console.warn('Could not save store:', err);
    }
}

export function exportProgressJson(store) {
    const payload = {
        exportedAt: new Date().toISOString(),
        app: 'toeic-master-2026',
        data: store
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `toeic-progress-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export async function parseImportedProgress(file) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = parsed?.data || parsed;
    if (!incoming || (typeof incoming.history !== 'object' && typeof incoming.etsRc !== 'object' && typeof incoming.etsLc !== 'object' && typeof incoming.etsFull !== 'object')) {
        throw new Error('File JSON không đúng định dạng sao lưu TOEIC Master.');
    }
    return normalizeStore(incoming);
}

export function getSavedTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function setSavedTheme(isDark) {
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
}
