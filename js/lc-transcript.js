import { fetchJson, renderCueBadges, renderQuestion } from './parallel-text.js?v=20261231a';

/** Load an ETS Listening test; `transcript` maps track id -> EN/VI segment. */
export async function loadLcTest(meta) {
    const [test, { segments }] = await Promise.all([
        fetchJson(meta.path),
        fetchJson(meta.transcriptPath)
    ]);
    return { ...test, transcript: segments };
}

function renderLine(line, isRevealed) {
    const cues = (line.cues || []).filter(isRevealed);
    return `
        <div class="p-2.5 rounded-xl ${cues.length ? 'bg-amber-50 dark:bg-amber-950/30' : ''}">
            <div class="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed">
                ${line.speaker ? `<span class="px-1.5 py-0.5 mr-1 rounded bg-blue-600 text-white text-[10px] font-bold">${line.speaker}</span>` : ''}
                ${line.en}
                ${renderCueBadges(cues)}
            </div>
            <div class="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${line.vi}</div>
        </div>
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
