const LETTERS = ['A', 'B', 'C', 'D'];

async function fetchJson(path) {
    const resp = await fetch(path);
    if (!resp.ok) throw new Error(`Không tải được ${path}`);
    return resp.json();
}

/**
 * Load an ETS Listening test. `transcript` maps track id -> EN/VI segment, or is null
 * when the test only has scanned transcript pages.
 */
export async function loadLcTest(meta) {
    const [test, transcript] = await Promise.all([
        fetchJson(meta.path),
        meta.transcriptPath ? fetchJson(meta.transcriptPath) : null
    ]);
    return { ...test, transcript: transcript?.segments ?? null };
}

/**
 * Estimate the scanned transcript page where a track starts (can be off by one page).
 */
export function estimateTranscriptPage(track, pageCount) {
    const q = track.questions[0];
    if (track.part === 1) return q <= 3 ? 1 : 2;
    if (track.part === 2) return q === 7 ? 2 : 3 + Math.floor((q - 8) / 5);
    if (track.part === 3) return 7 + (q - 32) / 3;
    return pageCount - 9 + Math.round((((q - 71) / 3) * 8) / 9);
}

export function renderTranscriptTabButton({ id, active, locked }) {
    const cls = active
        ? 'bg-blue-600 text-white'
        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
    return `
        <button id="${id}" ${locked ? 'disabled title="Mở sau khi nộp bài" aria-label="Transcript, mở sau khi nộp bài"' : ''} class="px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-50 disabled:cursor-not-allowed ${cls}">
            ${locked ? '<i class="fa-solid fa-lock mr-1"></i>' : ''}Transcript
        </button>
    `;
}

export function renderTranscriptPartPills(tracks, currentTrackIdx, dataAttr) {
    const activePart = tracks[currentTrackIdx].part;
    return [1, 2, 3, 4].map(part => {
        const firstTrackNum = tracks.findIndex(t => t.part === part) + 1;
        const cls = part === activePart
            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
        return `<button ${dataAttr}="${firstTrackNum}" class="px-2 py-1 rounded-lg text-[11px] font-bold ${cls}">P${part}</button>`;
    }).join('');
}

function renderLine(line, isRevealed) {
    const cues = (line.cues || []).filter(isRevealed);
    return `
        <div class="p-2.5 rounded-xl ${cues.length ? 'bg-amber-50 dark:bg-amber-950/30' : ''}">
            <div class="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed">
                ${line.speaker ? `<span class="px-1.5 py-0.5 mr-1 rounded bg-blue-600 text-white text-[10px] font-bold">${line.speaker}</span>` : ''}
                ${line.en}
                ${cues.map(q => `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 text-[10px] font-bold whitespace-nowrap">Câu ${q}</span>`).join('')}
            </div>
            <div class="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${line.vi}</div>
        </div>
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
            <div class="text-sm font-semibold text-slate-900 dark:text-white">(${letter}) ${option.en}</div>
            <div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300">${option.vi}</div>
        </li>
    `;
}

function renderQuestion(question, { answers, correctAnswers, isRevealed }) {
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
                    <span class="ml-1 text-sm font-semibold text-slate-900 dark:text-white">${question.en}</span>
                    <div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300">${question.vi}</div>
                ` : ''}
            </div>
            <ul class="space-y-1.5">
                ${question.options.map((option, idx) => renderOption(option, LETTERS[idx], state)).join('')}
            </ul>
        </section>
    `;
}

/**
 * EN/VI transcript of one track. Answers and answer cues only show for questions
 * where `isRevealed(qNum)` is true.
 */
export function renderTranscriptText({ track, segment, answers, correctAnswers, isRevealed }) {
    return `
        <article class="w-full max-w-[780px] p-3 sm:p-5 rounded-lg shadow-md bg-white dark:bg-slate-900 space-y-4">
            <header class="flex flex-wrap items-baseline justify-between gap-2">
                <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">Part ${track.part} • ${track.label}</h3>
                <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">${segment.speakers}</span>
            </header>
            ${segment.lines.length ? `<div class="space-y-1">${segment.lines.map(line => renderLine(line, isRevealed)).join('')}</div>` : ''}
            ${segment.questions.map(q => renderQuestion(q, { answers, correctAnswers, isRevealed })).join('')}
        </article>
    `;
}
