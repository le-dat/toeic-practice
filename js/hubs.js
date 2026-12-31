import {
    ETS_TEST_NUMBERS, KINDS, PART_RANGES,
    attemptState, countAnswers, formatClock, getAttempt, secondsLeft
} from './ets-attempts.js?v=20261231a';
import { MINI_SETS, PART5_SETS, PART_NAMES, parseRoute, resumeInfo, routeQuery, routeTitle } from './routes.js?v=20261231a';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, SELECT } from './ui.js?v=20261231a';

const PARTS = Object.keys(PART_NAMES).map(Number);
const MUTED = 'text-slate-500 dark:text-slate-400';
const H2 = 'text-sm font-bold text-slate-900 dark:text-white';
const routeAttr = (route) => routeQuery(route).replaceAll('&', '&amp;');
const testName = (num) => `ETS Test ${String(num).padStart(2, '0')}`;

/* ---------- Hubs. Buttons carry `data-go` (a route query) or `data-sheet`; app.js handles both. ---------- */

export function renderHub(tab, context) {
    return { learn: learnHub, exam: examHub, review: reviewHub }[tab](context);
}

function heading(title, detail) {
    return `<header><h1 class="text-xl font-bold text-slate-900 dark:text-white">${title}</h1><p class="mt-0.5 text-sm ${MUTED}">${detail}</p></header>`;
}

function resumeCard({ store, bank }, accepts) {
    for (const query of store.recent) {
        const route = parseRoute(query);
        const info = accepts(route) && resumeInfo(route, store, bank);
        if (info) {
            return `
                <button data-go="${routeAttr(route)}" class="w-full flex items-center gap-3 p-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-left transition-colors">
                    <i class="fa-solid fa-play w-6 text-center"></i>
                    <span class="min-w-0"><span class="block text-sm font-bold truncate">Làm tiếp: ${info.title}</span><span class="block text-xs text-blue-100 tabular-nums">${info.detail}</span></span>
                </button>
            `;
        }
    }
    return '';
}

function learnHub(context) {
    const { store, bank } = context;
    const overall = bank.progress(bank.all, store);
    const row = (part) => {
        const { done, total } = bank.progress(bank.select({ part }, store), store);
        return `
            <button data-sheet="part" data-part="${part}" class="w-full min-h-[3.5rem] px-4 py-2 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                <span class="w-14 text-sm font-bold text-blue-600 dark:text-blue-400 shrink-0">Part ${part}</span>
                <span class="flex-1 min-w-0 text-sm font-medium truncate">${PART_NAMES[part]}</span>
                <span class="text-xs tabular-nums ${done === total ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : MUTED}">${done}/${total}</span>
                <i class="fa-solid fa-chevron-right text-xs text-slate-400"></i>
            </button>
        `;
    };
    const group = (title, parts) => `
        <section class="space-y-2">
            <h2 class="${H2}">${title}</h2>
            <div class="${CARD} overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">${parts.map(row).join('')}</div>
        </section>
    `;
    return `
        ${heading('Luyện tập', overall.done === 0
            ? 'Chọn một Part. Trả lời xong là có đáp án và giải thích ngay.'
            : `Đã làm ${overall.done}/${overall.total} câu, đúng ${Math.round((overall.correct / overall.done) * 100)}%`)}
        ${resumeCard(context, () => true)}
        <div class="grid gap-5 md:grid-cols-2 items-start">
            ${group('Nghe', PARTS.slice(0, 4))}
            ${group('Đọc', PARTS.slice(4))}
        </div>
    `;
}

function attemptLabel(kind, attempt) {
    const { total, minutes, bestKey, maxScore } = KINDS[kind];
    if (attemptState(attempt) === 'active') return { text: `Đang làm ${countAnswers(attempt)}/${total}`, cls: 'text-amber-700 dark:text-amber-400 font-semibold' };
    if (attempt?.[bestKey] != null) return { text: `${attempt[bestKey]}/${maxScore}`, cls: 'text-emerald-700 dark:text-emerald-400 font-semibold' };
    return { text: `${minutes} phút`, cls: MUTED };
}

function examHub(context) {
    const { store } = context;
    const card = (testNum) => `
        <article class="${CARD} p-3 space-y-2">
            <h2 class="${H2} px-1">${testName(testNum)}</h2>
            <div class="grid grid-cols-3 gap-2">
                ${Object.keys(KINDS).map(kind => {
                    const { text, cls } = attemptLabel(kind, getAttempt(store, { kind, testNum }));
                    return `
                        <button data-sheet="exam" data-kind="${kind}" data-test="${testNum}" class="min-h-[3.5rem] px-1 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors">
                            <span class="block text-sm font-bold">${KINDS[kind].label}</span>
                            <span class="block text-[11px] leading-tight tabular-nums ${cls}">${text}</span>
                        </button>
                    `;
                }).join('')}
            </div>
        </article>
    `;
    return `
        ${heading('Thi thử', 'Đồng hồ chỉ chạy sau khi bạn bấm Bắt đầu.')}
        ${resumeCard(context, (route) => route.mode === 'test' || (route.mode === 'ets' && !route.practice))}
        <button data-sheet="mini" class="${CARD} w-full min-h-[3.5rem] px-4 py-2 flex items-center gap-3 text-left hover:border-blue-400 transition-colors">
            <i class="fa-regular fa-clock w-6 text-center text-blue-600 dark:text-blue-400"></i>
            <span class="flex-1"><span class="block text-sm font-bold">Mini test 15 phút</span><span class="block text-xs ${MUTED}">25–30 câu, có kết quả theo chủ đề</span></span>
            <i class="fa-solid fa-chevron-right text-xs text-slate-400"></i>
        </button>
        <div class="grid gap-3 md:grid-cols-2">${ETS_TEST_NUMBERS.map(card).join('')}</div>
    `;
}

function reviewHub({ store, bank }) {
    const wrongCount = (part) => bank.select({ part }, store).filter(q => store.history[q.id]?.correct === false).length;
    const wrongParts = PARTS.map(part => ({ part, count: wrongCount(part) })).filter(({ count }) => count > 0);
    const wrongCards = bank.select({ source: 'wrong' }, store).length;
    const flagged = bank.select({ source: 'flagged' }, store).length;
    const done = ETS_TEST_NUMBERS.flatMap(testNum => Object.keys(KINDS)
        .map(kind => ({ mode: 'ets', kind, testNum, practice: false }))
        .filter(route => attemptState(getAttempt(store, route)) === 'done'));

    const go = (route, label, count) => `
        <button data-go="${routeAttr(route)}" class="${BTN_SECONDARY}">${label} <span class="ml-1 tabular-nums ${MUTED}">${count}</span></button>
    `;
    const section = (title, content) => `<section class="${CARD} p-4 space-y-3"><h2 class="${H2}">${title}</h2>${content}</section>`;
    const empty = (text) => `<p class="text-sm ${MUTED}">${text}</p>`;

    return `
        ${heading('Ôn lại', 'Câu sai và câu đánh dấu lấy từ kho luyện tập và mini test.')}
        ${section('Câu làm sai', wrongParts.length === 0
            ? empty('Chưa có câu sai nào.')
            : `<div class="flex flex-wrap gap-2">
                ${wrongParts.length > 1 && wrongCards > 0 ? go({ mode: 'practice', source: 'wrong' }, 'Part 1–5', wrongCards) : ''}
                ${wrongParts.map(({ part, count }) => go({ mode: 'practice', source: part <= 5 ? 'wrong' : 'bank', part }, `Part ${part}`, count)).join('')}
            </div>`)}
        ${section('Câu đánh dấu', flagged === 0
            ? empty('Bấm "Đánh dấu" ở góc câu hỏi khi luyện tập để lưu câu vào đây.')
            : go({ mode: 'practice', source: 'flagged' }, 'Xem câu đã đánh dấu', flagged))}
        ${section('Đề đã nộp', done.length === 0
            ? empty('Sau khi nộp một đề ở mục Thi thử, bạn xem lại đáp án, transcript và bản dịch tại đây.')
            : `<div class="-mx-4 -mb-4 border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                ${done.map(route => `
                    <button data-go="${routeAttr(route)}" class="w-full min-h-[3.25rem] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <span class="flex-1 text-sm font-medium">ETS ${routeTitle(route)}</span>
                        <span class="text-xs tabular-nums ${MUTED}">Cao nhất ${attemptLabel(route.kind, getAttempt(store, route)).text}</span>
                        <i class="fa-solid fa-chevron-right text-xs text-slate-400"></i>
                    </button>
                `).join('')}
            </div>`)}
    `;
}

/* ---------- Sheets opened from the hubs ---------- */

export function partSheet(part, { store }) {
    const kind = part <= 4 ? 'lc' : 'rc';
    const [min, max] = PART_RANGES[part];
    const field = (label, id, options) => `
        <label class="block space-y-1.5"><span class="text-xs font-semibold ${MUTED}">${label}</span><select id="${id}" class="${SELECT}">${options}</select></label>
    `;
    return `
        <section class="space-y-3">
            <h3 class="${H2}">Kho nền tảng</h3>
            ${part === 5 ? `
                ${field('Bộ đề', 'part-set', `${Object.entries(PART5_SETS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}<option value="">Cả 3 đề</option>`)}
                ${field('Chuyên đề', 'part-topic', '<option value="">Tất cả chuyên đề</option>')}
            ` : ''}
            <p id="part-progress" class="text-sm ${MUTED}"></p>
            <div class="flex gap-2">
                <button id="part-start" class="${BTN_PRIMARY} flex-1"></button>
                <button id="part-restart" class="${BTN_SECONDARY}">Làm lại từ đầu</button>
            </div>
        </section>
        <section class="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div><h3 class="${H2}">Đề ETS 2026</h3><p class="text-xs ${MUTED}">Chấm từng câu, không tính giờ, xem được ${kind === 'lc' ? 'transcript' : 'bản dịch'} ngay.</p></div>
            <div class="grid grid-cols-5 gap-2">
                ${ETS_TEST_NUMBERS.map(testNum => {
                    const done = countAnswers(getAttempt(store, { kind, testNum, practice: true }), [min, max]);
                    return `
                        <button data-go="${routeAttr({ mode: 'ets', kind, testNum, practice: true, part })}" class="min-h-[3.25rem] rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-400 transition-colors">
                            <span class="block text-sm font-bold">${testNum}</span>
                            <span class="block text-[11px] tabular-nums ${done > 0 ? 'text-blue-600 dark:text-blue-400 font-semibold' : MUTED}">${done}/${max - min + 1}</span>
                        </button>
                    `;
                }).join('')}
            </div>
        </section>
    `;
}

export function examSheet(route, { store }) {
    const attempt = getAttempt(store, route);
    const { total, minutes, bestKey, maxScore } = KINDS[route.kind];
    const best = attempt?.[bestKey] != null ? ` Điểm cao nhất: ${attempt[bestKey]}/${maxScore}.` : '';
    const view = {
        new: { detail: `${total} câu trong ${minutes} phút.${best}`, primary: 'Bắt đầu' },
        active: { detail: `Đã trả lời ${countAnswers(attempt)}/${total} câu, còn ${attempt && formatClock(secondsLeft(route.kind, attempt))}.${best}`, primary: 'Làm tiếp' },
        done: { detail: `Đã nộp bài.${best}`, primary: 'Xem lại bài' }
    };
    const state = attemptState(attempt);
    return `
        <p class="text-sm text-slate-600 dark:text-slate-300">${view[state].detail}</p>
        <div class="flex gap-2">
            <button id="exam-go" class="${BTN_PRIMARY} flex-1">${view[state].primary}</button>
            ${state === 'new' ? '' : `<button id="exam-restart" class="${BTN_SECONDARY}">Làm lại từ đầu</button>`}
        </div>
    `;
}

export function miniSheet({ store, bank }) {
    const active = resumeInfo({ mode: 'test' }, store, bank);
    return `
        ${active ? `
            <button id="mini-resume" class="${BTN_PRIMARY} w-full">Làm tiếp bài dở (${active.detail})</button>
        ` : ''}
        <label class="block space-y-1.5"><span class="text-xs font-semibold ${MUTED}">Đề</span>
            <select id="mini-set" class="${SELECT}">${['mini_mix', '1', '2', '3', 'random'].map(set => `<option value="${set}">${MINI_SETS[set]}</option>`).join('')}</select>
        </label>
        <button id="mini-start" class="${active ? BTN_SECONDARY : BTN_PRIMARY} w-full">${active ? 'Bỏ bài dở, làm bài mới' : 'Bắt đầu'}</button>
    `;
}

export function settingsSheet(isDark) {
    const row = (id, icon, label, cls = '') => `
        <button id="${id}" class="w-full min-h-[3rem] flex items-center gap-3 text-left text-sm font-medium ${cls}"><i class="${icon} w-6 text-center"></i>${label}</button>
    `;
    return `
        <div class="divide-y divide-slate-100 dark:divide-slate-800">
            ${row('set-theme', isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon', isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối')}
            ${row('set-export', 'fa-solid fa-download', 'Sao lưu tiến độ ra file')}
            ${row('set-import', 'fa-solid fa-upload', 'Khôi phục tiến độ từ file')}
            ${row('set-reset', 'fa-solid fa-trash-can', 'Xóa toàn bộ tiến độ', 'text-rose-600 dark:text-rose-400')}
        </div>
    `;
}
