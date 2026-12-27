import { estimateRcPage } from './ets-shared.js?v=20261227b';
import { escapeHtml, fetchJson, optionText, renderQuestion } from './parallel-text.js?v=20261227b';

/**
 * Load an ETS Reading test. `translation` lists EN/VI question groups in page order,
 * or is null when the test has not been translated.
 */
export async function loadRcTest(meta) {
    const [test, translation] = await Promise.all([
        fetchJson(meta.path),
        meta.translationPath ? fetchJson(meta.translationPath) : null
    ]);
    return { ...test, translation: translation?.groups ?? null };
}

/** Index of the group printed on `page`; a group can span two pages. */
export function findGroupIndex(groups, page) {
    return groups.findLastIndex(g => g.page <= page);
}

/** Page to open for a question: exact group page in the translation, estimated page in the scan. */
export function rcPageForQuestion(test, qNum, isTranslation) {
    if (!isTranslation) return estimateRcPage(qNum);
    return test.translation.find(g => g.questions.some(q => q.q === qNum)).page;
}

export function scrollToQuestion(stageId, qNum) {
    document.querySelector(`#${stageId} [data-tr-question="${qNum}"]`)?.scrollIntoView({ block: 'center' });
}

/**
 * Blanks are written `{131}` in English and `{131|bản dịch}` in Vietnamese.
 * They stay empty until the question is revealed.
 */
function createBlankFormatter(questions, { correctAnswers, isRevealed }) {
    const byNumber = new Map(questions.map(q => [q.q, q]));
    return (text) => escapeHtml(text).replace(/\{(\d+)(?:\|([^}]*))?\}/g, (_, num, vi) => {
        const qNum = Number(num);
        if (!isRevealed(qNum)) {
            return `<span class="font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">(${num}) -------</span>`;
        }
        const fill = vi ?? escapeHtml(optionText(byNumber.get(qNum), correctAnswers[num], 'en'));
        return `<mark data-tr-blank="${num}" class="px-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-100">${fill}</mark>`;
    });
}

function renderPair(pair, formatText) {
    return `
        <div>
            <div class="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed break-words">${formatText(pair.en)}</div>
            ${pair.vi ? `<div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">${formatText(pair.vi)}</div>` : ''}
        </div>
    `;
}

function renderTable(rows, formatText) {
    return `
        <div class="overflow-x-auto">
            <table class="w-full border-collapse">
                ${rows.map(row => `
                    <tr class="${row.header ? 'bg-slate-100 dark:bg-slate-800' : ''}">
                        ${row.cells.map(cell => `<td class="p-2 align-top border border-slate-200 dark:border-slate-700">${renderPair(cell, formatText)}</td>`).join('')}
                    </tr>
                `).join('')}
            </table>
        </div>
    `;
}

function renderPassage(passage, formatText) {
    const { en, vi } = passage.label;
    return `
        <section class="p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-4">
            <div class="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">${vi ? `${en} • ${vi}` : en}</div>
            ${passage.blocks.map(block => block.rows
                ? renderTable(block.rows, formatText)
                : `<div class="space-y-2">${block.lines.map(line => renderPair(line, formatText)).join('')}</div>`).join('')}
        </section>
    `;
}

function partOf(qNum) {
    if (qNum <= 130) return 5;
    return qNum <= 146 ? 6 : 7;
}

/** EN/VI view of one question group; answers only show where `isRevealed(qNum)` is true. */
export function renderTranslationText({ group, answers, correctAnswers, isRevealed }) {
    const formatText = createBlankFormatter(group.questions, { correctAnswers, isRevealed });
    return `
        <article class="w-full max-w-[780px] p-3 sm:p-5 rounded-lg shadow-md bg-white dark:bg-slate-900 space-y-4">
            <header class="space-y-1">
                <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">Part ${partOf(group.questions[0].q)} • Câu ${group.id.replace('-', '–')}</h3>
                ${group.intro ? renderPair(group.intro, escapeHtml) : ''}
            </header>
            ${group.passages.map(p => renderPassage(p, formatText)).join('')}
            ${group.questions.map(q => renderQuestion(q, { answers, correctAnswers, isRevealed, formatText })).join('')}
        </article>
    `;
}
