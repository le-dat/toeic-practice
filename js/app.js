import {
    createDefaultStore,
    exportProgressJson,
    getSavedTheme,
    loadStore,
    parseImportedProgress,
    saveStore,
    setSavedTheme
} from './storage.js?v=20261231a';
import { QuestionBank } from './question-bank.js?v=20261231a';
import { PracticeSession, createMini } from './practice-session.js?v=20261231a';
import { EtsSession } from './ets-session.js?v=20261231a';
import { attemptState, getAttempt, startAttempt } from './ets-attempts.js?v=20261231a';
import { PART_NAMES, parseRoute, routeQuery, routeTab, routeTitle } from './routes.js?v=20261231a';
import { examSheet, miniSheet, partSheet, renderHub, settingsSheet } from './hubs.js?v=20261231a';
import { bindDialog, closeDialogs, closeSheet, openConfirm, openSheet } from './ui.js?v=20261231a';
import { fetchJson } from './parallel-text.js?v=20261231a';

const MAX_RECENT = 8;

const byId = (id) => document.getElementById(id);
const store = loadStore();
let bank;
let practice;
let ets;
let route;

/* ---------- Router: the URL decides what is on screen ---------- */

/** `inApp` marks entries that have one of our own screens behind them, so "back" can use history. */
function navigate(next, { replace = false } = {}) {
    if (replace) history.replaceState({ inApp: Boolean(history.state?.inApp) }, '', routeQuery(next));
    else history.pushState({ inApp: true }, '', routeQuery(next));
    show(next);
}

function leaveSession() {
    if (history.state?.inApp) history.back();
    else navigate({ tab: routeTab(route) }, { replace: true });
}

function show(next) {
    closeDialogs();
    practice.close();
    ets.close();
    route = next;

    if (route.tab) {
        showHub();
        return;
    }
    if (route.mode === 'ets') {
        if (route.practice && !getAttempt(store, route)) startAttempt(store, route);
        if (attemptState(getAttempt(store, route)) === 'new') {
            const requested = route;
            navigate({ tab: 'exam' }, { replace: true });
            openExamSheet(requested);
            return;
        }
        document.body.dataset.view = 'ets';
        ets.open(route);
    } else if (route.mode === 'test') {
        if (!store.mini) {
            navigate({ tab: 'exam' }, { replace: true });
            openMiniSheet();
            return;
        }
        document.body.dataset.view = 'card';
        practice.openMini();
    } else {
        document.body.dataset.view = 'card';
        if (!practice.openPractice(route)) {
            navigate({ tab: routeTab(route) }, { replace: true });
            return;
        }
    }
    document.title = `${routeTitle(route)} | TOEIC Master 2026`;
    remember(route);
}

function showHub() {
    document.body.dataset.view = 'hub';
    document.title = 'TOEIC Master 2026';
    byId('hub-container').innerHTML = renderHub(route.tab, { store, bank });
    document.querySelectorAll('[data-tab]').forEach(btn => {
        if (btn.dataset.tab === route.tab) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
}

function remember(current) {
    const query = routeQuery(current);
    store.recent = [query, ...store.recent.filter(q => q !== query)].slice(0, MAX_RECENT);
    saveStore(store);
}

/* ---------- Sheets ---------- */

function openPartSheet(part) {
    const body = openSheet(`Part ${part}: ${PART_NAMES[part]}`, partSheet(part, { store }));
    const setSelect = body.querySelector('#part-set');
    const topicSelect = body.querySelector('#part-topic');
    const chosenRoute = () => ({
        mode: 'practice',
        source: 'bank',
        part,
        set: Number(setSelect?.value) || undefined,
        topic: topicSelect?.value || undefined
    });
    const refresh = () => {
        const { done, total } = bank.progress(bank.select(chosenRoute(), store), store);
        body.querySelector('#part-progress').textContent = total === 0 ? 'Không có câu nào khớp.' : `Đã làm ${done}/${total} câu`;
        const start = body.querySelector('#part-start');
        start.disabled = total === 0;
        start.textContent = done === 0 ? 'Bắt đầu' : (done < total ? 'Làm tiếp' : 'Xem lại');
        body.querySelector('#part-restart').classList.toggle('hidden', done === 0);
    };

    if (topicSelect) {
        const topics = new Set(bank.select({ part }, store).map(q => q.topic));
        topicSelect.insertAdjacentHTML('beforeend', [...topics].map(t => `<option value="${t}">${bank.raw.TOPIC_NAMES[t]}</option>`).join(''));
        [setSelect, topicSelect].forEach(select => select.addEventListener('change', refresh));
    }
    body.querySelector('#part-start').addEventListener('click', () => navigate(chosenRoute()));
    body.querySelector('#part-restart').addEventListener('click', () => {
        const questions = bank.select(chosenRoute(), store);
        const { done } = bank.progress(questions, store);
        openConfirm('Làm lại từ đầu?', `Kết quả của ${done} câu đã làm trong phần này sẽ bị xóa.`, () => {
            questions.forEach(q => delete store.history[q.id]);
            saveStore(store);
            navigate(chosenRoute());
        });
    });
    refresh();
}

function openExamSheet(target) {
    const body = openSheet(`ETS ${routeTitle(target)}`, examSheet(target, { store }));
    const start = () => {
        startAttempt(store, target);
        saveStore(store);
        navigate(target);
    };
    body.querySelector('#exam-go').addEventListener('click', () => {
        if (attemptState(getAttempt(store, target)) === 'new') start();
        else navigate(target);
    });
    body.querySelector('#exam-restart')?.addEventListener('click', () => openConfirm(
        'Làm lại từ đầu?',
        'Mọi đáp án của lần làm này sẽ bị xóa. Điểm cao nhất vẫn được giữ lại.',
        start
    ));
}

function openMiniSheet() {
    const body = openSheet('Mini test 15 phút', miniSheet({ store, bank }));
    body.querySelector('#mini-resume')?.addEventListener('click', () => navigate({ mode: 'test' }));
    body.querySelector('#mini-start').addEventListener('click', () => {
        createMini(store, bank, body.querySelector('#mini-set').value);
        saveStore(store);
        navigate({ mode: 'test' });
    });
}

function applyTheme(isDark) {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]').content = isDark ? '#0f172a' : '#ffffff';
}

function openSettings() {
    const isDark = document.documentElement.classList.contains('dark');
    const body = openSheet('Cài đặt', settingsSheet(isDark));
    body.querySelector('#set-theme').addEventListener('click', () => {
        setSavedTheme(!isDark);
        applyTheme(!isDark);
        openSettings();
    });
    body.querySelector('#set-export').addEventListener('click', () => exportProgressJson(store));
    body.querySelector('#set-import').addEventListener('click', () => byId('import-json-input').click());
    body.querySelector('#set-reset').addEventListener('click', () => openConfirm(
        'Xóa toàn bộ tiến độ?',
        'Kết quả luyện tập, mini test, mọi đề ETS Nghe, Đọc, Full và các câu đánh dấu sẽ bị xóa. Không thể hoàn tác nếu chưa sao lưu.',
        () => replaceStore(createDefaultStore())
    ));
}

function replaceStore(next) {
    Object.assign(store, next);
    saveStore(store);
    closeSheet();
    showHub();
}

async function importProgress(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
        const imported = await parseImportedProgress(file);
        openConfirm('Khôi phục tiến độ?', 'Tiến độ hiện tại trên máy này sẽ được thay bằng dữ liệu trong file.', () => replaceStore(imported));
    } catch (err) {
        openConfirm('Không đọc được file', err.message, () => {});
    }
}

/* ---------- Startup ---------- */

const SHEETS = {
    part: ({ part }) => openPartSheet(Number(part)),
    exam: ({ kind, test }) => openExamSheet({ mode: 'ets', kind, testNum: Number(test), practice: false }),
    mini: openMiniSheet,
    settings: openSettings
};

function bindEvents() {
    ['sheet', 'confirm-modal'].forEach(id => bindDialog(byId(id)));
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tab], [data-go], [data-sheet]');
        if (!btn) return;
        if (btn.dataset.tab) navigate({ tab: btn.dataset.tab }, { replace: true });
        else if (btn.dataset.go) navigate(parseRoute(btn.dataset.go));
        else SHEETS[btn.dataset.sheet](btn.dataset);
    });
    byId('session-back').addEventListener('click', leaveSession);
    byId('import-json-input').addEventListener('change', importProgress);
    window.addEventListener('popstate', () => show(parseRoute(location.search)));
    window.addEventListener('pagehide', () => saveStore(store));
    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || document.querySelector('dialog:modal')) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.body.dataset.view === 'card') practice.handleKey(e);
        else if (document.body.dataset.view === 'ets') ets.handleKey(e);
    });
}

async function bootstrap() {
    applyTheme(getSavedTheme());
    try {
        const manifest = await fetchJson('data/manifest.json');
        bank = new QuestionBank(await fetchJson(manifest.practiceBase.path));
        practice = new PracticeSession({ store, saveStore, bank, onExit: leaveSession });
        ets = new EtsSession({ container: byId('ets-container'), store, saveStore });
        ets.setManifest(manifest);
        bindEvents();
        show(parseRoute(location.search));
    } catch (err) {
        console.error(err);
        byId('hub-container').innerHTML = '<p class="text-sm text-rose-600 dark:text-rose-400">Không tải được dữ liệu. Hãy mở trang qua HTTP server (ví dụ: python3 -m http.server) rồi tải lại.</p>';
    }
}

bootstrap();
