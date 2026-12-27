const LETTERS = ['A', 'B', 'C', 'D'];

export async function fetchJson(path) {
    const resp = await fetch(path);
    if (!resp.ok) throw new Error(`Không tải được ${path}`);
    return resp.json();
}

export function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function optionText(question, letter, lang) {
    return question.options[LETTERS.indexOf(letter)][lang];
}

/** Bring a rendered question into view inside its doc stage. */
export function scrollToQuestion(stageId, qNum, block = 'center') {
    document.querySelector(`#${stageId} [data-tr-question="${qNum}"]`)?.scrollIntoView({ block });
}

/** Doc-pane tab that stays locked until its content may be shown. */
export function renderLockableTabButton({ id, label, active, locked }) {
    const cls = active
        ? 'bg-blue-600 text-white'
        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
    return `
        <button id="${id}" ${locked ? `disabled title="Mở sau khi nộp bài" aria-label="${label}, mở sau khi nộp bài"` : ''} class="px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-50 disabled:cursor-not-allowed ${cls}">
            ${locked ? '<i class="fa-solid fa-lock mr-1"></i>' : ''}${label}
        </button>
    `;
}

function renderOption(option, letter, { chosen, correct, revealed }) {
    let cls = 'border-slate-200 dark:border-slate-700';
    if (revealed && letter === correct) {
        cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
    } else if (letter === chosen) {
        cls = revealed
            ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40'
            : 'border-blue-500 bg-blue-50 dark:bg-blue-950/40';
    }
    return `
        <li data-tr-option="${letter}" class="px-2.5 py-2 rounded-xl border ${cls}">
            <div class="text-sm font-semibold text-slate-900 dark:text-white">(${letter}) ${escapeHtml(option.en)}</div>
            ${option.vi ? `<div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300">${escapeHtml(option.vi)}</div>` : ''}
        </li>
    `;
}

/** Badges naming the questions that a highlighted line answers. */
export function renderCueBadges(questions) {
    return questions.map(q => `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 text-[10px] font-bold whitespace-nowrap">Câu ${q}</span>`).join('');
}

function renderExplanation({ point, why, wrong }, correct) {
    return `
        <div data-tr-explanation class="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            <div class="font-bold text-blue-800 dark:text-blue-200">Vì sao chọn (${correct})? <span class="font-semibold text-blue-700 dark:text-blue-300">• ${escapeHtml(point)}</span></div>
            <p>${escapeHtml(why)}</p>
            <ul class="space-y-1">
                ${Object.entries(wrong).map(([letter, reason]) => `<li><span class="font-bold">(${letter})</span> ${escapeHtml(reason)}</li>`).join('')}
            </ul>
        </div>
    `;
}

/**
 * `formatText` turns raw question text into HTML; it defaults to plain escaping.
 * `explanation` is optional and only shows once the question is revealed.
 */
export function renderQuestion(question, { answers, correctAnswers, isRevealed, formatText = escapeHtml, explanation }) {
    const key = String(question.q);
    const state = {
        chosen: answers[key],
        correct: correctAnswers[key],
        revealed: isRevealed(question.q)
    };
    return `
        <section data-tr-question="${question.q}" class="space-y-2">
            <div>
                <span class="text-sm font-extrabold text-blue-600 dark:text-blue-400">Câu ${question.q}</span>
                ${question.en ? `
                    <span class="ml-1 text-sm font-semibold text-slate-900 dark:text-white">${formatText(question.en)}</span>
                    <div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300">${formatText(question.vi)}</div>
                ` : ''}
            </div>
            <ul class="space-y-1.5">
                ${question.options.map((option, idx) => renderOption(option, LETTERS[idx], state)).join('')}
            </ul>
            ${explanation && state.revealed ? renderExplanation(explanation, state.correct) : ''}
        </section>
    `;
}
