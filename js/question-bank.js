/** Part 1-2 options are read aloud in A/B/C/D order, so they must never be shuffled. */
function hasFixedOrder(q) {
    return q.part === 1 || q.part === 2;
}

/** Copy of a question whose options are displayed in `order` (a list of original indexes). */
export function withOrder(q, order) {
    if (!order) return q;
    return {
        ...q,
        order,
        options: order.map(idx => q.options[idx]),
        optionNotes: Array.isArray(q.optionNotes) ? order.map(idx => q.optionNotes[idx]) : q.optionNotes,
        correct: order.indexOf(q.correct)
    };
}

export function shuffleList(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export function shuffleOptions(q) {
    return hasFixedOrder(q) ? q : withOrder(q, shuffleList(q.options.map((_, idx) => idx)));
}

/** Saved answers use original option indexes, because the displayed order changes every session. */
export function toOriginalIndex(q, displayedIdx) {
    return q.order ? q.order[displayedIdx] : displayedIdx;
}

export function toDisplayedIndex(q, originalIdx) {
    return q.order ? q.order.indexOf(originalIdx) : originalIdx;
}

/**
 * Displayed index of the saved answer. Saves made before `choice` existed only recorded the shuffled
 * position (`selected`), so a wrong answer to a shuffled question cannot be recovered from them.
 */
export function savedSelection(q, record) {
    if (!record) return undefined;
    if (record.correct) return q.correct;
    const original = record.choice ?? (hasFixedOrder(q) ? record.selected : undefined);
    return original === undefined ? undefined : toDisplayedIndex(q, original);
}

export class QuestionBank {
    constructor(raw) {
        this.raw = raw;
        this.cards = [...raw.LISTENING_BANK, ...raw.PART5_BANK];
        this.all = [
            ...this.cards,
            ...raw.READING_GROUPS.flatMap(g => g.questions.map(q => ({ ...q, part: g.part })))
        ];
        this.byId = new Map(this.all.map(q => [String(q.id), q]));
    }

    readingGroup(part) {
        return this.raw.READING_GROUPS.find(g => g.part === part);
    }

    /** Questions of a practice route, in their original option order. */
    select({ source = 'bank', part, set, topic }, store) {
        if (source === 'bank') {
            return this.all.filter(q => q.part === part
                && (!set || q.set === set)
                && (!topic || q.topic === topic));
        }
        const flagged = new Set(store.flagged);
        return this.cards.filter(q => (!part || q.part === part)
            && (source === 'wrong' ? store.history[q.id]?.correct === false : flagged.has(String(q.id))));
    }

    progress(questions, store) {
        const records = questions.map(q => store.history[q.id]).filter(Boolean);
        return { total: questions.length, done: records.length, correct: records.filter(r => r.correct).length };
    }
}
