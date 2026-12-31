export const PART_RANGES = {
    1: [1, 6], 2: [7, 31], 3: [32, 70], 4: [71, 100],
    5: [101, 130], 6: [131, 146], 7: [147, 200]
};

export function partOf(qNum) {
    return Number(Object.keys(PART_RANGES).find(part => qNum <= PART_RANGES[part][1]));
}

export const KINDS = {
    lc: { label: 'Nghe', sections: ['lc'], parts: [1, 2, 3, 4], total: 100, minutes: 45, bucket: 'etsLc', bestKey: 'bestScore', maxScore: 100 },
    rc: { label: 'Đọc', sections: ['rc'], parts: [5, 6, 7], total: 100, minutes: 75, bucket: 'etsRc', bestKey: 'bestScore', maxScore: 100 },
    full: { label: 'Full', sections: ['lc', 'rc'], parts: [1, 2, 3, 4, 5, 6, 7], total: 200, minutes: 120, bucket: 'etsFull', bestKey: 'bestTotalScore', maxScore: 990 }
};

export const ETS_TEST_NUMBERS = Array.from({ length: 10 }, (_, idx) => idx + 1);

/** An attempt is addressed by `{ kind, testNum, practice }`; exam and practice answers never mix. */
function locate(store, { kind, testNum, practice }) {
    return {
        bucket: practice ? store.etsPractice : store[KINDS[kind].bucket],
        key: `ets-2026-${kind}-${String(testNum).padStart(2, '0')}`
    };
}

export function getAttempt(store, ref) {
    const { bucket, key } = locate(store, ref);
    return bucket[key];
}

/** Start over with no answers; the best score of earlier attempts is kept. */
export function startAttempt(store, ref) {
    const { bucket, key } = locate(store, ref);
    const { bestKey } = KINDS[ref.kind];
    bucket[key] = {
        started: true,
        submitted: false,
        // Answers of older attempts are not in the review history yet; see backfillHistory().
        recorded: true,
        answers: {},
        elapsedSeconds: 0,
        [bestKey]: bucket[key]?.[bestKey] ?? null
    };
    return bucket[key];
}

/** 'new' | 'active' | 'done' */
export function attemptState(attempt) {
    if (attempt?.submitted) return 'done';
    return attempt?.started ? 'active' : 'new';
}

export function countAnswers(attempt, [min, max] = [1, 200]) {
    return Object.keys(attempt?.answers ?? {}).filter(q => q >= min && q <= max).length;
}

export function secondsLeft(kind, attempt) {
    return Math.max(60, KINDS[kind].minutes * 60 - (attempt.elapsedSeconds || 0));
}

export function formatClock(seconds) {
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Reference TOEIC L&R section score estimator (5-495, step 5). */
function estimateSectionScore(rawCorrect) {
    if (rawCorrect <= 6) return 5;
    if (rawCorrect >= 95) return 495;
    return Math.round((5 + ((rawCorrect - 6) * 490) / 89) / 5) * 5;
}

/** `correctAnswers` maps question number -> letter for every section of the test. */
export function gradeAttempt(kind, answers, correctAnswers) {
    const parts = {};
    const sections = { lc: 0, rc: 0 };
    for (const part of KINDS[kind].parts) {
        const [min, max] = PART_RANGES[part];
        let right = 0;
        for (let q = min; q <= max; q++) {
            if (answers[q] && answers[q] === correctAnswers[q]) right++;
        }
        parts[part] = { right, total: max - min + 1 };
        sections[part <= 4 ? 'lc' : 'rc'] += right;
    }
    const correct = sections.lc + sections.rc;
    const scaled = { lc: estimateSectionScore(sections.lc), rc: estimateSectionScore(sections.rc) };
    return { parts, sections, correct, scaled, score: kind === 'full' ? scaled.lc + scaled.rc : correct };
}
