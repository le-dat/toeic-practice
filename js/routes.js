import { KINDS, PART_RANGES, attemptState, countAnswers, formatClock, getAttempt, secondsLeft } from './ets-attempts.js?v=20261231d';

export const PART_NAMES = {
    1: 'Mô tả tranh', 2: 'Hỏi đáp', 3: 'Hội thoại', 4: 'Bài nói', 5: 'Ngữ pháp', 6: 'Điền đoạn văn', 7: 'Đọc hiểu'
};
export const PART5_SETS = {
    1: 'Đề 1: Chuẩn quốc tế', 2: 'Đề 2: Kinh doanh & AI 4.0', 3: 'Đề 3: Bẫy ngữ pháp 850+'
};
export const MINI_SETS = {
    mini_mix: 'Mini Test Part 1–5 (25 câu)', 1: 'Part 5, Đề 1 (30 câu)', 2: 'Part 5, Đề 2 (30 câu)',
    3: 'Part 5, Đề 3 (30 câu)', random: 'Part 5, đề trộn (30 câu)'
};

const TABS = ['learn', 'exam', 'review'];

/**
 * The URL query is the only source of the current screen:
 *   { tab }                                              a hub
 *   { mode: 'practice', source, part, set, topic }       the question bank ('bank'), or review
 *                                                        of 'wrong' and 'flagged' questions
 *   { mode: 'test' }                                     the running mini test
 *   { mode: 'ets', kind, testNum, practice, part }       an ETS test
 */
export function parseRoute(search) {
    const params = new URLSearchParams(search);
    const mode = params.get('mode');
    const number = (name) => Number(params.get(name)) || undefined;
    const part = PART_RANGES[number('part')] ? number('part') : undefined;

    if (mode === 'test') return { mode };
    if (mode === 'practice') {
        const source = params.get('source') ?? 'bank';
        if (source === 'bank' && !part) return { tab: 'learn' };
        return { mode, source, part, set: number('set'), topic: params.get('topic') ?? undefined };
    }
    const kind = mode?.replace('ets-', '');
    if (mode?.startsWith('ets-') && KINDS[kind]) {
        // Older links carry the full test id ("ets-2026-lc-03") instead of its number.
        const testNum = Number(params.get('test')?.match(/\d+$/)?.[0] ?? 1);
        if (testNum < 1 || testNum > 10) return { tab: 'exam' };
        const practice = params.get('practice') === '1' && kind !== 'full';
        return { mode: 'ets', kind, testNum, practice, part: KINDS[kind].parts.includes(part) ? part : undefined };
    }
    return { tab: TABS.includes(params.get('tab')) ? params.get('tab') : 'learn' };
}

export function routeQuery(route) {
    const fields = route.mode === 'ets'
        ? { mode: `ets-${route.kind}`, test: route.testNum, practice: route.practice ? 1 : undefined, part: route.part }
        : { ...route, source: route.source === 'bank' ? undefined : route.source };
    const params = new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== undefined));
    return `?${params}`;
}

/** Hub that a screen belongs to. */
export function routeTab(route) {
    if (route.tab) return route.tab;
    if (route.mode === 'practice') return route.source === 'bank' ? 'learn' : 'review';
    return route.practice ? 'learn' : 'exam';
}

export function routeTitle(route) {
    if (route.mode === 'test') return 'Mini test';
    if (route.mode === 'ets') {
        const name = `Test ${String(route.testNum).padStart(2, '0')}`;
        return route.practice && route.part ? `${name}, Part ${route.part}` : `${name} ${KINDS[route.kind].label}`;
    }
    if (route.source === 'wrong') return route.part ? `Câu sai Part ${route.part}` : 'Câu làm sai';
    if (route.source === 'flagged') return route.part ? `Đánh dấu Part ${route.part}` : 'Câu đánh dấu';
    return route.set ? `Part ${route.part}, Đề ${route.set}` : `Part ${route.part}`;
}

/** The unfinished review round of a route, if that is the one in `store.review`. */
export function activeReview({ source, part }, { review }) {
    const isSame = review?.source === source && review.part === part;
    return isSame && Object.keys(review.answers).length < review.keys.length ? review : null;
}

/** What "Làm tiếp" shows for a route, or null when there is nothing left to continue. */
export function resumeInfo(route, store, bank) {
    const title = routeTitle(route);
    if (route.mode === 'test') {
        const { mini } = store;
        return mini && { title, detail: `${Object.keys(mini.answers).length}/${mini.items.length} câu, còn ${formatClock(mini.secondsLeft)}` };
    }
    if (route.mode === 'ets') {
        const attempt = getAttempt(store, route);
        if (attemptState(attempt) !== 'active') return null;
        if (route.practice) {
            const range = route.part ? PART_RANGES[route.part] : undefined;
            const total = range ? range[1] - range[0] + 1 : KINDS[route.kind].total;
            const done = countAnswers(attempt, range);
            return done > 0 && done < total ? { title, detail: `${done}/${total} câu` } : null;
        }
        return { title, detail: `${countAnswers(attempt)}/${KINDS[route.kind].total} câu, còn ${formatClock(secondsLeft(route.kind, attempt))}` };
    }
    if (route.mode !== 'practice') return null;
    if (route.source !== 'bank') {
        const review = activeReview(route, store);
        return review && { title, detail: `${Object.keys(review.answers).length}/${review.keys.length} câu` };
    }
    const { done, total } = bank.progress(bank.select(route), store);
    return done > 0 && done < total ? { title, detail: `${done}/${total} câu` } : null;
}
