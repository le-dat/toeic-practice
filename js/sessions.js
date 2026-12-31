import { savedSelection, shuffleList, shuffleOptions, toDisplayedIndex, toOriginalIndex, withOrder } from './question-bank.js?v=20261231e';
import {
    ETS_TEST_NUMBERS, KINDS, PART_RANGES,
    countAnswers, formatClock, getAttempt, gradeAttempt, partOf, secondsLeft
} from './ets-attempts.js?v=20261231e';
import { activeReview } from './routes.js?v=20261231e';
import { bankGroupUnit, bankUnit, etsKey, etsUnits, parseEtsKey, pickQuestions } from './units.js?v=20261231e';

/*
 * A session is what the player runs. All of them share one shape:
 *
 *   units              see units.js
 *   isExam             answers stay hidden until submit(), and the clock runs
 *   isSubmitted
 *   isNumbered         questions are called by their printed number instead of their position
 *   answerOf(q)        displayed option index, or undefined
 *   setAnswer(q, idx)  outside exams, returns a function that takes the answer back
 *   startKey           question to open first
 *   onMove(q)          the question now on screen
 *   timer              { left, onTick(left) } for exams
 *   submit()           grade the exam
 *   result()           { headline, lines } once submitted
 *   restart            { message, run() } when it can be started over from inside
 *   countDue()         review only: questions still waiting after this round
 */

const LETTERS = ['A', 'B', 'C', 'D'];
const MINI_SECONDS = 900;
const REVIEW_SIZE = 10;

/**
 * `history` holds the latest result of every question; wrong ones are what "Ôn lại" lists.
 * Returns a function that restores the result from before.
 */
function record(store, q, idx) {
    const previous = store.history[q.key];
    store.history[q.key] = { choice: toOriginalIndex(q, idx), correct: idx === q.correct, at: Date.now() };
    return () => {
        if (previous) store.history[q.key] = previous;
        else delete store.history[q.key];
    };
}

function allQuestions(units) {
    return units.flatMap(unit => unit.questions);
}

export function createSession(route, context) {
    if (route.mode === 'ets') return etsSession(route, context);
    if (route.mode === 'test') return miniSession(context);
    return route.source === 'bank' ? bankSession(route, context) : reviewSession(route, context);
}

/* ---------- Practice from the question bank ---------- */

function bankSession(route, { store, bank }) {
    const picked = bank.select(route);
    const units = route.part >= 6
        ? [bankGroupUnit(bank.readingGroup(route.part), shuffleOptions)]
        : picked.map(q => bankUnit(bank, shuffleOptions(q)));
    const answers = new Map(allQuestions(units).map(q => [q.key, savedSelection(q, store.history[q.key])]));
    return {
        units,
        answerOf: (q) => answers.get(q.key),
        setAnswer: (q, idx) => {
            answers.set(q.key, idx);
            const restore = record(store, q, idx);
            return () => {
                answers.delete(q.key);
                restore();
            };
        },
        restart: {
            message: 'Kết quả đã làm trong phần này sẽ bị xóa.',
            run: () => picked.forEach(q => delete store.history[q.id])
        }
    };
}

/* ---------- Mini test ---------- */

/** Draw the questions of a mini test and save it, so it survives leaving the screen or a reload. */
export function createMini(store, bank, set) {
    const part = (n) => bank.select({ part: n });
    let questions;
    if (set === 'mini_mix') {
        questions = [
            ...part(1).slice(0, 3), ...part(2).slice(0, 6), ...part(3).slice(0, 3), ...part(4).slice(0, 3),
            ...shuffleList(part(5)).slice(0, 10)
        ];
    } else if (set === 'random') {
        questions = shuffleList(part(5)).slice(0, 30);
    } else {
        questions = bank.select({ part: 5, set: Number(set) });
    }
    store.mini = {
        items: questions.map(q => ({ id: q.id, order: shuffleOptions(q).order })),
        answers: {},
        index: 0,
        secondsLeft: MINI_SECONDS
    };
}

function miniSession({ store, bank }) {
    const { mini } = store;
    const units = mini.items.map(({ id, order }) => bankUnit(bank, withOrder(bank.byId.get(String(id)), order)));
    const questions = allQuestions(units);
    const session = {
        units,
        isExam: true,
        isSubmitted: false,
        startKey: questions[mini.index].key,
        answerOf: (q) => (q.key in mini.answers ? toDisplayedIndex(q, mini.answers[q.key]) : undefined),
        setAnswer: (q, idx) => { mini.answers[q.key] = toOriginalIndex(q, idx); },
        onMove: (q) => { mini.index = questions.indexOf(q); },
        timer: { left: mini.secondsLeft, onTick: (left) => { mini.secondsLeft = left; } },
        submit: () => {
            session.isSubmitted = true;
            questions.filter(q => q.key in mini.answers).forEach(q => record(store, q, session.answerOf(q)));
            store.mini = null;
        },
        result: () => {
            const topics = new Map();
            for (const q of questions) {
                const topic = topics.get(q.source) ?? { right: 0, total: 0 };
                topic.total++;
                if (session.answerOf(q) === q.correct) topic.right++;
                topics.set(q.source, topic);
            }
            const right = [...topics.values()].reduce((sum, topic) => sum + topic.right, 0);
            return {
                score: `${right}/${questions.length}`,
                headline: `Đúng ${right}/${questions.length} câu trong ${formatClock(MINI_SECONDS - mini.secondsLeft)}`,
                lines: [...topics].map(([name, topic]) => `${name}: ${topic.right}/${topic.total}`)
            };
        }
    };
    return session;
}

/* ---------- ETS tests ---------- */

async function etsSession(route, { store, library }) {
    const kind = KINDS[route.kind];
    const attempt = getAttempt(store, route);
    const tests = await Promise.all(kind.sections.map(section => library.section(section, route.testNum)));
    const units = kind.sections
        .flatMap((section, i) => etsUnits(section, route.testNum, tests[i]))
        .filter(unit => !route.part || unit.part === route.part);
    const answerOf = (q) => (attempt.answers[q.num] ? LETTERS.indexOf(attempt.answers[q.num]) : undefined);
    const correctAnswers = Object.assign({}, ...tests.map(t => t.answers));

    const session = {
        units,
        isExam: !route.practice,
        isSubmitted: attempt.submitted,
        isNumbered: true,
        startKey: attempt.lastQ && etsKey(attempt.lastQ <= 100 ? 'lc' : 'rc', route.testNum, attempt.lastQ),
        answerOf,
        setAnswer: (q, idx) => {
            attempt.answers[q.num] = LETTERS[idx];
            if (!route.practice) return undefined;
            const restore = record(store, q, idx);
            return () => {
                delete attempt.answers[q.num];
                restore();
            };
        },
        onMove: (q) => { attempt.lastQ = q.num; }
    };
    if (route.practice) {
        session.restart = {
            message: 'Đáp án đã làm trong phần này sẽ bị xóa.',
            run: () => {
                allQuestions(units).forEach(q => delete attempt.answers[q.num]);
                delete attempt.lastQ;
            }
        };
        return session;
    }

    session.timer = {
        left: secondsLeft(route.kind, attempt),
        onTick: (left) => { attempt.elapsedSeconds = kind.minutes * 60 - left; }
    };
    session.submit = () => {
        const { score } = gradeAttempt(route.kind, attempt.answers, correctAnswers);
        attempt.submitted = true;
        attempt.recorded = true;
        attempt[kind.bestKey] = Math.max(attempt[kind.bestKey] ?? 0, score);
        session.isSubmitted = true;
        allQuestions(units).filter(q => attempt.answers[q.num]).forEach(q => record(store, q, answerOf(q)));
    };
    session.result = () => {
        const { parts, sections, correct, scaled, score } = gradeAttempt(route.kind, attempt.answers, correctAnswers);
        const best = `Cao nhất: ${attempt[kind.bestKey]}/${kind.maxScore}`;
        const byPart = Object.entries(parts).map(([part, { right, total }]) => `Part ${part}: ${right}/${total}`);
        return route.kind === 'full'
            ? {
                score: `${score}/990`,
                headline: `Ước lượng ${score}/990 điểm, đúng ${correct}/200 câu`,
                lines: [`Nghe ${scaled.lc}/495 (${sections.lc}/100)`, `Đọc ${scaled.rc}/495 (${sections.rc}/100)`, ...byPart, best]
            }
            : { score: `${correct}/100`, headline: `Đúng ${correct}/100 câu`, lines: [...byPart, best] };
    };
    return session;
}

/* ---------- Review of wrong and flagged questions, from every source ---------- */

function keyPart(key, bank) {
    const ets = parseEtsKey(key);
    return ets ? partOf(ets.num) : bank.byId.get(key)?.part;
}

/** Keys to review, grouped by Part. `source` is 'wrong' or 'flagged'. */
export function reviewKeys(source, { store, bank }) {
    const keys = source === 'wrong'
        ? Object.keys(store.history).filter(key => !store.history[key].correct)
        : store.flagged;
    const byPart = new Map();
    for (const key of keys) {
        const part = keyPart(key, bank);
        if (part) byPart.set(part, [...(byPart.get(part) ?? []), key]);
    }
    return new Map([...byPart].sort(([a], [b]) => a - b));
}

/** Questions answered so far in each Part, from the question bank and from ETS tests, plus the overall result. */
export function answeredSoFar({ store, bank }) {
    const parts = new Map(Object.keys(PART_RANGES).map(part => [Number(part), { bank: 0, ets: 0 }]));
    let done = 0;
    let correct = 0;
    for (const [key, result] of Object.entries(store.history)) {
        const counts = parts.get(keyPart(key, bank));
        if (!counts) continue;
        counts[parseEtsKey(key) ? 'ets' : 'bank']++;
        done++;
        if (result.correct) correct++;
    }
    return { parts, done, correct };
}

/** Units containing any of `keys`, showing only the questions that pass `isPicked`. */
async function loadReviewUnits(keys, isPicked, { bank, library }) {
    const wanted = new Set(keys);
    const tests = new Set(keys.map(parseEtsKey).filter(Boolean).map(({ section, testNum }) => `${section}-${testNum}`));
    const etsLists = await Promise.all([...tests].map(async (id) => {
        const [section, testNum] = [id.slice(0, 2), Number(id.slice(3))];
        const units = etsUnits(section, testNum, await library.section(section, testNum));
        allQuestions(units).forEach(q => { q.source = `Test ${String(testNum).padStart(2, '0')}, câu ${q.num}`; });
        return units;
    }));
    const units = [
        ...bank.all.filter(q => q.part <= 5 && wanted.has(String(q.id))).map(q => bankUnit(bank, shuffleOptions(q))),
        ...[6, 7].map(part => bankGroupUnit(bank.readingGroup(part), shuffleOptions)),
        ...etsLists.flat()
    ].filter(unit => unit.questions.some(q => wanted.has(q.key)));
    return pickQuestions(units, isPicked);
}

/**
 * Pick the next round: about REVIEW_SIZE questions, starting with those not seen for longest.
 * Questions sharing a recording or passage stay together.
 */
async function drawReview(due, context) {
    const { history } = context.store;
    const age = (key) => history[key]?.at ?? 0;
    const oldest = [...due].sort((a, b) => age(a) - age(b)).slice(0, REVIEW_SIZE);
    const rank = new Map(oldest.map((key, i) => [key, i]));
    const isDue = new Set(due);
    const units = await loadReviewUnits(oldest, q => isDue.has(q.key), context);
    const firstRank = (unit) => Math.min(...unit.questions.map(q => rank.get(q.key) ?? Infinity));

    const round = [];
    for (const unit of units.sort((a, b) => firstRank(a) - firstRank(b))) {
        if (allQuestions(round).length >= REVIEW_SIZE) break;
        round.push(unit);
    }
    return round;
}

async function reviewSession(route, context) {
    const { store } = context;
    const { source, part } = route;
    const dueKeys = () => {
        const byPart = reviewKeys(source, context);
        return part ? byPart.get(part) ?? [] : [...byPart.values()].flat();
    };

    const saved = activeReview(route, store);
    const savedKeys = new Set(saved?.keys);
    const units = saved
        ? await loadReviewUnits(saved.keys, q => savedKeys.has(q.key), context)
        : await drawReview(dueKeys(), context);
    units.sort((a, b) => a.part - b.part);
    // Answers start empty: these questions are here to be tried again.
    const review = saved ?? { source, part, keys: allQuestions(units).map(q => q.key), answers: {} };
    if (units.length > 0) store.review = review;
    return {
        units,
        answerOf: (q) => (q.key in review.answers ? toDisplayedIndex(q, review.answers[q.key]) : undefined),
        setAnswer: (q, idx) => {
            review.answers[q.key] = toOriginalIndex(q, idx);
            const restore = record(store, q, idx);
            return () => {
                delete review.answers[q.key];
                restore();
            };
        },
        countDue: () => dueKeys().filter(key => !review.keys.includes(key)).length
    };
}

/**
 * ETS answers given before results went into `history` are graded here, once, so they show up in
 * "Ôn lại" too. Resolves to whether anything was added.
 */
export async function backfillHistory({ store, library }) {
    const refs = ETS_TEST_NUMBERS.flatMap(testNum => [
        ...Object.keys(KINDS).map(kind => ({ kind, testNum })),
        { kind: 'lc', testNum, practice: true },
        { kind: 'rc', testNum, practice: true }
    ]);
    const pending = refs.filter(ref => {
        const attempt = getAttempt(store, ref);
        return attempt && !attempt.recorded && countAnswers(attempt) > 0 && (ref.practice || attempt.submitted);
    });
    await Promise.all(pending.map(async (ref) => {
        const attempt = getAttempt(store, ref);
        const { sections } = KINDS[ref.kind];
        const answers = Object.assign({}, ...await Promise.all(sections.map(section => library.answers(section, ref.testNum))));
        for (const [num, letter] of Object.entries(attempt.answers)) {
            const key = etsKey(num <= 100 ? 'lc' : 'rc', ref.testNum, num);
            store.history[key] ??= { choice: LETTERS.indexOf(letter), correct: letter === answers[num] };
        }
        attempt.recorded = true;
    }));
    return pending.length > 0;
}

