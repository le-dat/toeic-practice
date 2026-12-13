const STORAGE_KEY = 'toeic_master_2026_v4';
const LEGACY_STORAGE_KEY = 'toeic_master_2026_v3';
const THEME_KEY = 'toeic_theme';

function createDefaultStore() {
    return {
        version: 4,
        history: {},
        etsRc: {},
        etsLc: {},
        etsFull: {},
        flagged: []
    };
}

export function loadStore() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            return {
                version: 4,
                history: parsed?.history || {},
                etsRc: parsed?.etsRc || {},
                etsLc: parsed?.etsLc || {},
                etsFull: parsed?.etsFull || {},
                flagged: Array.isArray(parsed?.flagged) ? parsed.flagged : []
            };
        }

        const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacyRaw) {
            const legacy = JSON.parse(legacyRaw);
            const migrated = createDefaultStore();
            if (legacy && typeof legacy.history === 'object') {
                migrated.history = legacy.history;
            }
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
    return {
        version: 4,
        history: incoming.history || {},
        etsRc: incoming.etsRc || {},
        etsLc: incoming.etsLc || {},
        etsFull: incoming.etsFull || {},
        flagged: Array.isArray(incoming.flagged) ? incoming.flagged : []
    };
}

export function getSavedTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function setSavedTheme(isDark) {
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
}
