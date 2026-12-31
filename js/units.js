import { escapeHtml } from './html.js?v=20261231e';
import { partOf } from './ets-attempts.js?v=20261231e';

/*
 * A unit is what is shown and heard together: one question, one conversation with its three
 * questions, or one passage with its questions. Every kind of session is a list of units.
 *
 *   Unit      { part, questions, audio?, figure?, stage?, script?, pages? }
 *     audio   { url } for a recording, { lines } for text read by the device
 *     figure  HTML shown above the questions (graphic)
 *     stage   (context) => HTML shown in its own area (photo, passages), or '' for none
 *     script  (context) => HTML of the EN/VI transcript
 *     pages   scanned pages of the original test
 *   Question  { key, part, num?, source?, correct, order?, prompt, vi?, options, isSpoken, explain? }
 *     prompt  (context) => HTML; options: [{ en, vi?, note? }]
 *     isSpoken: options are only heard, so they stay hidden until the answer is revealed
 *
 * `context` is { isRevealed(question), showVi }.
 */

const LETTERS = ['A', 'B', 'C', 'D'];

export const etsKey = (section, testNum, num) => `${section}-${testNum}-${num}`;

export function parseEtsKey(key) {
    const match = /^(lc|rc)-(\d+)-(\d+)$/.exec(key);
    return match && { section: match[1], testNum: Number(match[2]), num: Number(match[3]) };
}

/* ---------- Shared pieces ---------- */

function cueBadges(nums) {
    return nums.map(num => `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 text-[0.6875rem] font-bold whitespace-nowrap">Câu ${num}</span>`).join('');
}

/**
 * Blanks are written `{131}` in English and `{131|bản dịch}` in Vietnamese.
 * They stay empty until their question is revealed. A blank on its own needs no number.
 */
function blankFormatter(questions, { isRevealed }, { isNumbered = true } = {}) {
    const byNum = new Map(questions.map(q => [q.num, q]));
    return (text) => escapeHtml(text).replace(/\{(\d+)(?:\|([^}]*))?\}/g, (_, num, vi) => {
        const question = byNum.get(Number(num));
        if (!isRevealed(question)) {
            return `<span data-blank="${num}" class="font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap">${isNumbered ? `(${num}) ` : ''}______</span>`;
        }
        return `<mark data-blank="${num}" class="px-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-100">${vi ?? escapeHtml(question.options[question.correct].en)}</mark>`;
    });
}

function pairHtml({ en, vi }, { format, cues, showVi }) {
    const nums = cues.get(en) ?? [];
    return `
        <div class="${nums.length ? '-mx-2 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40' : ''}">
            <div class="break-words">${format(en)}${cueBadges(nums)}</div>
            ${showVi && vi ? `<div class="mt-0.5 text-sm text-slate-600 dark:text-slate-300 break-words">${format(vi)}</div>` : ''}
        </div>
    `;
}

function passageHtml({ label, blocks }, context) {
    const table = (rows) => `
        <div data-scroll-x class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
                ${rows.map(row => `
                    <tr class="${row.header ? 'bg-slate-100 dark:bg-slate-800 font-semibold' : ''}">
                        ${row.cells.map(cell => `<td class="p-2 align-top border border-slate-200 dark:border-slate-700">${pairHtml(cell, context)}</td>`).join('')}
                    </tr>
                `).join('')}
            </table>
        </div>
    `;
    return `
        <section class="py-4 first:pt-0 border-b last:border-0 border-slate-200 dark:border-slate-800 space-y-3">
            <div class="text-xs font-bold text-slate-500 dark:text-slate-400">${escapeHtml(label.en)}</div>
            ${blocks.map(block => block.rows
                ? table(block.rows)
                : `<div class="space-y-1.5">${block.lines.map(line => pairHtml(line, context)).join('')}</div>`).join('')}
        </section>
    `;
}

/** Part of a scanned page: `crop` is [x, y, width, height] in the pixels of `pageSize`. */
function cropHtml({ src, crop: [x, y, w, h], pageSize: [pageW, pageH], alt, maxHeight }) {
    return `
        <div role="img" aria-label="${alt}" class="relative mx-auto overflow-hidden rounded-xl bg-white" style="aspect-ratio: ${w} / ${h}; width: min(100%, calc(${maxHeight} * ${(w / h).toFixed(4)}))">
            <img src="${src}" alt="" class="absolute max-w-none" style="width: ${(pageW / w) * 100}%; left: ${(-x / w) * 100}%; top: ${(-y / h) * 100}%; height: ${(pageH / h) * 100}%">
        </div>
    `;
}

function scriptLineHtml({ speaker, en, vi }, { cues = [], lineIdx } = {}) {
    const tag = lineIdx === undefined ? 'div' : 'button';
    return `
        <${tag} ${lineIdx === undefined ? '' : `data-line="${lineIdx}"`} class="block w-full text-left px-2 py-1.5 rounded-lg ${cues.length ? 'bg-amber-50 dark:bg-amber-950/40' : ''}">
            <span class="block text-[0.9375rem] leading-relaxed">${speaker ? `<b class="mr-1 text-blue-700 dark:text-blue-400">${escapeHtml(speaker)}:</b>` : ''}${escapeHtml(en)}${cueBadges(cues)}</span>
            <span class="block text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${escapeHtml(vi)}</span>
        </${tag}>
    `;
}

/** Fills the space above the A/B/C buttons, which keeps them where the thumb is, as in Part 1. */
function listeningHint(question) {
    return ({ isRevealed }) => (isRevealed(question)
        ? ''
        : `<div class="py-10 text-center text-slate-500 dark:text-slate-400"><i class="fa-solid fa-headphones text-3xl"></i><p class="mt-3 text-sm">Nghe câu hỏi và ba câu trả lời, rồi chọn đáp án.</p></div>`);
}

/* ---------- Question bank ---------- */

function grammarGuide(guide) {
    return `
        <details class="mt-3 pt-3 border-t border-blue-200/70 dark:border-blue-900">
            <summary class="min-h-[2.75rem] flex items-center cursor-pointer font-bold text-blue-800 dark:text-blue-200">${guide.title}</summary>
            <p class="py-2">${guide.howToSpot}</p>
            <ul class="space-y-2">
                ${guide.cases.map(c => `<li><b>${c.label}</b><br><span class="font-mono text-[0.8125rem]">${c.formula}</span><br>${c.example}</li>`).join('')}
            </ul>
        </details>
    `;
}

/** `q` comes from the bank with its options already in display order. */
export function bankUnit(bank, q) {
    const isSpoken = q.part <= 2;
    const lines = q.transcript;
    const { PART1_SCENES, TOPIC_NAMES, GRAMMAR_GUIDES } = bank.raw;
    const options = q.options.map((text, idx) => {
        const line = isSpoken && lines.find(l => l.speaker === LETTERS[idx]);
        return {
            en: line ? line.en.replace(/^\([A-D]\)\s*/, '') : text,
            vi: line ? line.vi : undefined,
            note: q.optionNotes?.[idx]?.replace(/^(Đúng|Sai):\s*/i, '')
        };
    });
    const spokenQuestion = q.part === 2 && lines.find(l => l.speaker === 'Q');
    const fill = (revealed) => (revealed
        ? `<mark class="px-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-100">${options[q.correct].en}</mark>`
        : '<span class="inline-block w-20 border-b-2 border-blue-600 dark:border-blue-400" aria-label="chỗ trống"></span>');
    const guide = GRAMMAR_GUIDES[q.part === 5 ? q.topic : ''];

    const question = {
        key: String(q.id),
        part: q.part,
        source: TOPIC_NAMES[q.topic],
        order: q.order,
        correct: q.correct,
        isSpoken,
        prompt: ({ isRevealed }) => {
            if (q.part === 5) return q.sentence.replace(/_{3,}/, fill(isRevealed(question)));
            if (spokenQuestion && isRevealed(question)) return escapeHtml(spokenQuestion.en.replace(/^Question:\s*/, ''));
            return isSpoken ? '' : escapeHtml(q.prompt);
        },
        vi: spokenQuestion ? spokenQuestion.vi.replace(/^Câu hỏi:\s*/, '') : (isSpoken ? undefined : q.translation),
        options,
        explain: q.rule || guide ? () => `${q.rule ?? ''}${guide ? grammarGuide(guide) : ''}` : undefined
    };
    return {
        part: q.part,
        audio: lines && { lines },
        figure: q.graphicHtml && `<div data-scroll-x class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">${q.graphicHtml}</div>`,
        stage: q.part === 2
            ? listeningHint(question)
            : q.scene && (() => `<div class="max-w-lg mx-auto rounded-xl overflow-hidden">${PART1_SCENES[q.scene]}</div>`),
        script: lines && !isSpoken ? () => lines.map((line, lineIdx) => scriptLineHtml(line, { lineIdx })).join('') : undefined,
        questions: [question]
    };
}

/** Part 6-7 sample: `[131]` in its passages marks a blank. */
export function bankGroupUnit(group, shuffle) {
    const questions = group.questions.map(raw => {
        const q = shuffle(raw);
        return {
            key: String(q.id),
            part: group.part,
            num: q.number,
            order: q.order,
            correct: q.correct,
            prompt: () => escapeHtml(q.prompt),
            options: q.options.map((en, idx) => ({ en, note: q.optionNotes?.[idx]?.replace(/^(Đúng|Sai):\s*/i, '') })),
            explain: q.rule && (() => q.rule)
        };
    });
    return {
        part: group.part,
        stage: (context) => {
            const format = blankFormatter(questions, context);
            return group.passages.map(({ label, content }) => `
                <section class="py-4 first:pt-0 border-b last:border-0 border-slate-200 dark:border-slate-800 space-y-2">
                    <div class="text-xs font-bold text-slate-500 dark:text-slate-400">${escapeHtml(label)}</div>
                    <p class="whitespace-pre-wrap break-words">${format(content.replace(/\[(\d+)\]/g, '{$1}'))}</p>
                </section>
            `).join('');
        },
        questions
    };
}

/* ---------- ETS tests ---------- */

function etsQuestion(section, testNum, test, { q: num, en, vi, options }) {
    return {
        key: etsKey(section, testNum, num),
        part: partOf(num),
        num,
        correct: LETTERS.indexOf(test.answers[num]),
        isSpoken: partOf(num) <= 2,
        prompt: () => (en ? escapeHtml(en) : ''),
        vi: vi && escapeHtml(vi),
        options
    };
}

function lcUnits(testNum, test) {
    return test.tracks.map(track => {
        const segment = test.segments[track.id];
        const { part } = track;
        const src = test.pages[track.page - 1];
        const questions = segment.questions.map(raw => {
            const question = etsQuestion('lc', testNum, test, raw);
            if (question.isSpoken) question.prompt = ({ isRevealed }) => (raw.en && isRevealed(question) ? escapeHtml(raw.en) : '');
            return question;
        });
        const crop = (alt, maxHeight) => cropHtml({ src, crop: track.crop, pageSize: test.pageSize, alt, maxHeight });
        return {
            part,
            audio: { url: track.audio },
            stage: {
                1: () => crop(`Ảnh câu ${questions[0].num}`, '48dvh'),
                2: listeningHint(questions[0])
            }[part],
            figure: part >= 3 && track.crop ? crop('Biểu đồ của nhóm câu này', '34dvh') : undefined,
            script: part >= 3 ? ({ isRevealed }) => {
                const revealed = new Set(questions.filter(isRevealed).map(q => q.num));
                return segment.lines.map(line => scriptLineHtml(line, { cues: (line.cues ?? []).filter(num => revealed.has(num)) })).join('');
            } : undefined,
            pages: [src],
            questions
        };
    });
}

function rcUnits(testNum, test) {
    return test.groups.flatMap((group, idx) => {
        const lastPage = (test.groups[idx + 1]?.page ?? test.pages.length + 1) - 1;
        const pages = test.pages.slice(group.page - 1, lastPage);
        const questions = group.questions.map(raw => {
            const question = etsQuestion('rc', testNum, test, raw);
            const { point, why, wrong } = test.explanations[raw.q];
            question.options = raw.options.map((option, i) => ({ ...option, note: wrong[LETTERS[i]] }));
            question.explain = () => `<b class="text-blue-800 dark:text-blue-200">${escapeHtml(point)}.</b> ${escapeHtml(why)}`;
            return question;
        });
        group.questions.forEach((raw, i) => {
            const question = questions[i];
            question.prompt = (context) => (raw.en ? blankFormatter(questions, context, { isNumbered: question.part !== 5 })(raw.en) : `Chọn đáp án cho chỗ trống (${raw.q})`);
            question.vi = raw.vi && blankFormatter(questions, { isRevealed: () => true })(raw.vi);
        });

        if (group.passages.length === 0) return questions.map(question => ({ part: question.part, pages, questions: [question] }));

        return [{
            part: questions[0].part,
            pages,
            hasVi: true,
            stage: (context) => {
                const cues = new Map();
                for (const question of questions.filter(q => !q.isSkipped && context.isRevealed(q))) {
                    for (const line of test.explanations[question.num].evidence ?? []) {
                        cues.set(line, [...(cues.get(line) ?? []), question.num]);
                    }
                }
                const view = { format: blankFormatter(questions, context), cues, showVi: context.showVi };
                return group.passages.map(passage => passageHtml(passage, view)).join('');
            },
            questions
        }];
    });
}

export function etsUnits(section, testNum, test) {
    return section === 'lc' ? lcUnits(testNum, test) : rcUnits(testNum, test);
}

/** Keep only some questions of each unit; the rest still count as known, so their blanks are filled in. */
export function pickQuestions(units, isPicked) {
    return units.flatMap(unit => {
        const questions = unit.questions.filter(isPicked);
        if (questions.length === 0) return [];
        unit.questions.forEach(q => { q.isSkipped = !isPicked(q); });
        return [{ ...unit, questions }];
    });
}
