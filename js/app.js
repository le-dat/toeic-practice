import {
    createDefaultStore,
    exportProgressJson,
    getSavedTheme,
    loadStore,
    parseImportedProgress,
    saveStore,
    setSavedTheme
} from './storage.js?v=20261231d';
import { QuestionBank } from './question-bank.js?v=20261231d';
import { EtsLibrary } from './ets-library.js?v=20261231d';
import { backfillHistory, createMini, createSession } from './sessions.js?v=20261231d';
import { OfflineTests } from './offline.js?v=20261231d';
import { Player } from './player.js?v=20261231d';
import { attemptState, getAttempt, startAttempt } from './ets-attempts.js?v=20261231d';
import { PART_NAMES, parseRoute, routeQuery, routeTab, routeTitle } from './routes.js?v=20261231d';
import { examSheet, miniSheet, offlineSheet, partSheet, renderHub, settingsSheet } from './hubs.js?v=20261231d';
import { bindDialog, closeDialogs, closeSheet, openConfirm, openSheet } from './ui.js?v=20261231d';
import { fetchJson } from './html.js?v=20261231d';

const MAX_RECENT = 8;

const byId = (id) => document.getElementById(id);
const store = loadStore();
const save = () => saveStore(store);
let bank;
let library;
let player;
let offline;
let route;
let shownDepth;

/* ---------- Router: the URL decides what is on screen ---------- */

/** How many of our own screens are behind the current history entry. */
const historyDepth = () => history.state?.depth ?? 0;

function navigate(next, { replace = false } = {}) {
    shownDepth = historyDepth() + (replace ? 0 : 1);
    if (replace) history.replaceState({ depth: shownDepth }, '', routeQuery(next));
    else history.pushState({ depth: shownDepth }, '', routeQuery(next));
    show(next);
}

function leaveSession() {
    closeDialogs();
    if (historyDepth() > 0) history.back();
    else navigate({ tab: routeTab(route) }, { replace: true });
}

/**
 * Going back while a sheet is open closes the sheet and returns to the screen under it.
 * Browsers that close dialogs on "back" by themselves never get here.
 */
function onHistoryMove() {
    const next = parseRoute(location.search);
    const steps = shownDepth - historyDepth();
    const dialog = [...document.querySelectorAll('dialog:modal')].at(-1);
    if (dialog && steps > 0) {
        dialog.close();
        history.go(steps);
        return;
    }
    if (steps === 0 && routeQuery(next) === routeQuery(route)) return;
    shownDepth = historyDepth();
    show(next);
}

async function show(next) {
    closeDialogs();
    player.close();
    route = next;

    if (route.tab) {
        showHub();
        return;
    }
    if (route.mode === 'ets') {
        if (route.practice && !getAttempt(store, route)) startAttempt(store, route);
        if (attemptState(getAttempt(store, route)) === 'new') {
            navigate({ tab: 'exam' }, { replace: true });
            openExamSheet(next);
            return;
        }
    } else if (route.mode === 'test' && !store.mini) {
        navigate({ tab: 'exam' }, { replace: true });
        openMiniSheet();
        return;
    }

    document.body.dataset.view = 'loading';
    document.title = `${routeTitle(route)} | TOEIC Master 2026`;
    byId('loading-text').textContent = 'Đang tải...';
    let session;
    try {
        session = await createSession(route, { store, bank, library });
    } catch (err) {
        console.error(err);
        if (route === next) byId('loading-text').textContent = 'Không mở được bài. Đề chưa tải về máy cần có mạng để mở.';
        return;
    }
    if (route !== next) return;
    // Nothing to review, e.g. every wrong answer has been fixed since.
    if (session.units.length === 0) {
        navigate({ tab: routeTab(route) }, { replace: true });
        return;
    }
    document.body.dataset.view = 'player';
    player.open(session, routeTitle(route));
    remember(route);
}

function showHub() {
    document.body.dataset.view = 'hub';
    document.title = 'TOEIC Master 2026';
    renderCurrentHub();
    window.scrollTo(0, 0);
    if (route.tab === 'review') {
        backfillHistory({ store, library }).then(isChanged => {
            if (!isChanged) return;
            save();
            if (route.tab === 'review') renderCurrentHub();
        }).catch(console.error);
    }
}

function renderCurrentHub() {
    byId('hub-container').innerHTML = renderHub(route.tab, { store, bank, offline });
    document.querySelectorAll('[data-tab]').forEach(btn => {
        if (btn.dataset.tab === route.tab) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
}

function remember(current) {
    const query = routeQuery(current);
    store.recent = [query, ...store.recent.filter(q => q !== query)].slice(0, MAX_RECENT);
    save();
}

/** Try the wrong questions of a finished session again, in its place. */
function startReview(keys) {
    store.review = { source: 'wrong', keys, answers: {} };
    navigate({ mode: 'practice', source: 'wrong' }, { replace: true });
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
        const { done, total } = bank.progress(bank.select(chosenRoute()), store);
        body.querySelector('#part-progress').textContent = total === 0 ? 'Không có câu nào khớp.' : `Đã làm ${done}/${total} câu`;
        const start = body.querySelector('#part-start');
        start.disabled = total === 0;
        start.textContent = done === 0 ? 'Bắt đầu' : (done < total ? 'Làm tiếp' : 'Xem lại');
    };

    if (topicSelect) {
        const topics = new Set(bank.select({ part }).map(q => q.topic));
        topicSelect.insertAdjacentHTML('beforeend', [...topics].map(t => `<option value="${t}">${bank.raw.TOPIC_NAMES[t]}</option>`).join(''));
        [setSelect, topicSelect].forEach(select => select.addEventListener('change', refresh));
    }
    body.querySelector('#part-start').addEventListener('click', () => navigate(chosenRoute()));
    refresh();
}

function openExamSheet(target) {
    const body = openSheet(`ETS ${routeTitle(target)}`, examSheet(target, { store }));
    const start = () => {
        startAttempt(store, target);
        save();
        navigate(target);
    };
    body.querySelector('#exam-go').addEventListener('click', () => {
        if (attemptState(getAttempt(store, target)) === 'new') start();
        else navigate(target);
    });
    body.querySelector('#exam-restart')?.addEventListener('click', () => openConfirm({
        title: 'Làm lại từ đầu?',
        desc: 'Mọi đáp án của lần làm này sẽ bị xóa. Điểm cao nhất vẫn được giữ lại.',
        confirmLabel: 'Làm lại',
        onConfirm: start
    }));
}

function openMiniSheet() {
    const body = openSheet('Mini test 15 phút', miniSheet({ store, bank }));
    body.querySelector('#mini-resume')?.addEventListener('click', () => navigate({ mode: 'test' }));
    body.querySelector('#mini-start').addEventListener('click', () => {
        createMini(store, bank, body.querySelector('#mini-set').value);
        save();
        navigate({ mode: 'test' });
    });
}

function applyTheme(isDark) {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]').content = isDark ? '#0f172a' : '#ffffff';
}

function openSettings() {
    const isDark = document.documentElement.classList.contains('dark');
    const body = openSheet('Cài đặt', settingsSheet({ isDark, canDownload: offline.isSupported }));
    body.querySelector('#set-theme').addEventListener('click', () => {
        setSavedTheme(!isDark);
        applyTheme(!isDark);
        openSettings();
    });
    body.querySelector('#set-offline')?.addEventListener('click', openOfflineSheet);
    body.querySelector('#set-export').addEventListener('click', () => exportProgressJson(store));
    body.querySelector('#set-import').addEventListener('click', () => byId('import-json-input').click());
    body.querySelector('#set-reset').addEventListener('click', () => openConfirm({
        title: 'Xóa toàn bộ tiến độ?',
        desc: 'Kết quả luyện tập, mini test, mọi đề ETS Nghe, Đọc, Full và các câu đánh dấu sẽ bị xóa. Không thể hoàn tác nếu chưa sao lưu.',
        confirmLabel: 'Xóa hết',
        onConfirm: () => replaceStore(createDefaultStore())
    }));
}

let offlineBody = null;
let offlineState = '';

function openOfflineSheet() {
    offlineBody = openSheet('Tải đề về máy', '');
    offlineBody.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const testNum = Number(btn.dataset.test);
        if (btn.dataset.action === 'download') offline.download(testNum).catch(showDownloadError);
        else if (btn.dataset.action === 'stop') offline.downloads.get(testNum)?.abort();
        else offline.remove(testNum);
    });
    renderOffline();
}

function showDownloadError(err) {
    if (err.name === 'AbortError') return;
    console.error(err);
    openConfirm({
        title: 'Chưa tải xong',
        desc: err.name === 'QuotaExceededError'
            ? 'Máy không đủ chỗ trống. Xóa bớt đề đã tải rồi thử lại.'
            : 'Mất kết nối giữa chừng. Bấm Tải lần nữa, app sẽ tải tiếp phần còn lại.',
        confirmLabel: 'Đã hiểu'
    });
}

/** Refresh whatever shows download or connection state. Progress alone does not touch the hub. */
function renderOffline() {
    if (offlineBody?.isConnected) {
        const focused = document.activeElement.dataset.test;
        offlineBody.innerHTML = offlineSheet(offline);
        if (focused) offlineBody.querySelector(`[data-test="${focused}"]`)?.focus({ preventScroll: true });
    }
    const state = `${navigator.onLine} ${[...offline.saved]}`;
    if (state === offlineState) return;
    offlineState = state;
    if (route?.tab) renderCurrentHub();
}

function replaceStore(next) {
    Object.assign(store, next);
    save();
    closeSheet();
    showHub();
}

async function importProgress(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
        const imported = await parseImportedProgress(file);
        openConfirm({
            title: 'Khôi phục tiến độ?',
            desc: 'Tiến độ hiện tại trên máy này sẽ được thay bằng dữ liệu trong file.',
            confirmLabel: 'Khôi phục',
            onConfirm: () => replaceStore(imported)
        });
    } catch (err) {
        openConfirm({ title: 'Không đọc được file', desc: err.message, confirmLabel: 'Đã hiểu' });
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
    document.querySelectorAll('[data-leave]').forEach(btn => btn.addEventListener('click', leaveSession));
    byId('import-json-input').addEventListener('change', importProgress);
    window.addEventListener('popstate', onHistoryMove);
    window.addEventListener('pagehide', () => saveStore(store));
    ['online', 'offline'].forEach(type => window.addEventListener(type, renderOffline));
    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || document.querySelector('dialog:modal')) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        player.handleKey(e);
    });
}

async function bootstrap() {
    applyTheme(getSavedTheme());
    try {
        const manifest = await fetchJson('data/manifest.json');
        bank = new QuestionBank(await fetchJson(manifest.practiceBase.path));
        library = new EtsLibrary(manifest);
        player = new Player({ store, save, onExit: leaveSession, onRestart: () => show(route), onReview: startReview });
        offline = new OfflineTests({ library, onChange: renderOffline });
        bindEvents();
        shownDepth = historyDepth();
        show(parseRoute(location.search));
        offline.start().catch(console.error);
    } catch (err) {
        console.error(err);
        byId('hub-container').innerHTML = '<p class="text-sm text-rose-600 dark:text-rose-400">Không tải được dữ liệu. Hãy mở trang qua HTTP server (ví dụ: python3 -m http.server) rồi tải lại.</p>';
    }
}

bootstrap();
