import { AudioPlayer } from './audio-player.js?v=20261231e';
import { formatClock } from './ets-attempts.js?v=20261231e';
import { closeDialogs, closeSheet, openConfirm, openSheet, segmented, setSessionBar, BTN_PRIMARY, BTN_SECONDARY, SELECT } from './ui.js?v=20261231e';

const LETTERS = ['A', 'B', 'C', 'D'];
const SPEEDS = [[0.85, '0.85x'], [1, '1x'], [1.15, '1.15x']];
const ADVANCE_DELAY_MS = 250;
const TAP_GUARD_MS = 400;
const NOTICE_MS = 7000;
const SAVE_EVERY_SECONDS = 10;
// Longest option that fits half of a 390px screen on two lines, at the default text size.
const HALF_WIDTH_CHARS = 26;

const byId = (id) => document.getElementById(id);

/** HALF_WIDTH_CHARS for this screen and the text size the user has set. */
function halfWidthChars() {
    const textScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    return (HALF_WIDTH_CHARS * Math.min(1, window.innerWidth / 390)) / textScale;
}

/** Conversations show their questions together, so they can be read before listening. */
function toSteps(units) {
    return units.flatMap(unit => (unit.stage
        ? unit.questions.map(q => ({ unit, questions: [q] }))
        : [{ unit, questions: unit.questions }]));
}

/**
 * The one screen where questions are answered. It runs any session (see sessions.js) as a list of
 * steps: what fits on screen together, moved through with the same dock everywhere.
 */
export class Player {
    constructor({ store, save, onExit, onRestart, onReview }) {
        this.store = store;
        this.save = save;
        this.onExit = onExit;
        this.onRestart = onRestart;
        this.onReview = onReview;
        this.session = null;
        this.autoNext = true;
        this.audio = new AudioPlayer({
            onChange: () => this.renderAudio(),
            onEnded: () => this.onAudioEnded()
        });
        this.bindControls();
    }

    open(session, title) {
        this.session = session;
        this.title = title;
        this.steps = toSteps(session.units);
        this.questions = session.units.flatMap(unit => unit.questions);
        this.unit = null;
        this.showScript = new Map(); // unit -> chosen by the user; otherwise it follows the answers
        this.isListening = false;
        this.isPanelFolded = false;
        this.guardUntil = 0;
        this.filter = 'all';

        const start = this.steps.findIndex(step => step.questions.some(q => q.key === session.startKey));
        const firstOpen = this.steps.findIndex(step => step.questions.some(q => session.answerOf(q) === undefined));
        this.startTimer();
        this.goTo(Math.max(0, start >= 0 ? start : firstOpen));
    }

    close() {
        if (!this.session) return;
        this.stopTimer();
        clearTimeout(this.advanceTimer);
        this.hideNotice();
        this.audio.load(null);
        this.session = null;
        this.save();
    }

    /* ---------- State ---------- */

    get step() {
        return this.steps[this.stepIdx];
    }

    get isExamRunning() {
        return Boolean(this.session.isExam) && !this.session.isSubmitted;
    }

    isAnswered(q) {
        return this.session.answerOf(q) !== undefined;
    }

    isRevealed(q) {
        return Boolean(q.isSkipped || this.session.isSubmitted || (!this.session.isExam && this.isAnswered(q)));
    }

    isWrong(q) {
        return this.isRevealed(q) && this.isAnswered(q) && this.session.answerOf(q) !== q.correct;
    }

    isFlagged(q) {
        return this.store.flagged.includes(q.key);
    }

    /** Transcript or translation: open once the whole unit is answered, unless the user chose otherwise. */
    isScriptShown() {
        const { unit } = this.step;
        return this.showScript.get(unit) ?? unit.questions.every(q => this.isRevealed(q));
    }

    get context() {
        return { isRevealed: (q) => this.isRevealed(q), showVi: !this.isExamRunning && this.isScriptShown() };
    }

    labelOf(q) {
        return this.session.isNumbered ? q.num : this.questions.indexOf(q) + 1;
    }

    /* ---------- Timer ---------- */

    startTimer() {
        this.stopTimer();
        const { timer } = this.session;
        if (!timer || !this.isExamRunning) return;
        // Ticks stop while the phone is locked or another app is open, so the clock goes by real time.
        let countedUntil = Date.now();
        this.timer = setInterval(() => {
            const passed = Math.floor((Date.now() - countedUntil) / 1000);
            if (passed <= 0) return;
            countedUntil += passed * 1000;
            const before = timer.left;
            timer.left = Math.max(0, before - passed);
            timer.onTick(timer.left);
            this.renderStatus();
            if (Math.floor(before / SAVE_EVERY_SECONDS) !== Math.floor(timer.left / SAVE_EVERY_SECONDS)) this.save();
            if (timer.left === 0) this.submit();
        }, 1000);
    }

    stopTimer() {
        clearInterval(this.timer);
        this.timer = null;
    }

    /* ---------- Moving ---------- */

    goTo(idx, { play = this.isListening } = {}) {
        clearTimeout(this.advanceTimer);
        this.hideNotice();
        this.isPanelFolded = false;
        this.guardUntil = 0;
        this.stepIdx = idx;
        const { unit, questions } = this.step;
        this.session.onMove?.(questions[0]);

        const isNewUnit = unit !== this.unit;
        this.unit = unit;
        if (isNewUnit) {
            this.audio.load(unit.audio, `${this.title}, câu ${this.stepLabel()}`);
            if (unit.audio && play) this.audio.play();
        }
        const hadFocus = byId('player-panel').contains(document.activeElement);
        this.render();
        if (isNewUnit) byId('player-stage').scrollTop = 0;
        byId('player-panel').scrollTop = 0;
        if (hadFocus) byId('player-panel').focus({ preventScroll: true });
        this.scrollToBlank();
        this.save();
    }

    /** Next at the end hands in the exam, or sums up the practice. */
    move(delta) {
        const next = this.stepIdx + delta;
        if (next >= 0 && next < this.steps.length) this.goTo(next);
        else if (delta > 0 && this.isExamRunning) this.confirmSubmit();
        else if (delta > 0) this.openList({ isFinished: true });
    }

    openQuestion(q) {
        this.goTo(this.steps.findIndex(step => step.questions.includes(q)), { play: false });
        if (this.step.questions.length > 1) document.querySelector(`[data-question="${q.key}"]`).scrollIntoView({ block: 'nearest' });
    }

    /** The next step opens by itself, so a second tap meant for this one must not answer it. */
    advance() {
        if (this.stepIdx + 1 >= this.steps.length) return;
        this.goTo(this.stepIdx + 1);
        this.guardUntil = Date.now() + TAP_GUARD_MS;
    }

    onAudioEnded() {
        this.renderAudio();
        if (!this.isExamRunning || !this.autoNext) return;
        const { stepIdx } = this;
        const blanks = this.step.questions.filter(q => !this.isAnswered(q));
        const label = this.stepLabel();
        this.advance();
        if (blanks.length > 0 && this.stepIdx !== stepIdx) {
            this.showNotice(
                this.steps[stepIdx].questions.length > 1 ? `Câu ${label} còn ${blanks.length} câu trống.` : `Câu ${label} chưa trả lời.`,
                'Quay lại',
                () => this.goTo(stepIdx, { play: false })
            );
        }
    }

    scrollToBlank() {
        const [q] = this.step.questions;
        byId('player-stage').querySelector(`[data-blank="${q.num}"]`)?.scrollIntoView({ block: 'center' });
    }

    /* ---------- Answering ---------- */

    answer(q, idx) {
        if (this.isRevealed(q) || Date.now() < this.guardUntil) return;
        const isFirstAnswer = !this.isAnswered(q);
        const hadFocus = document.activeElement.matches('[data-option]');
        const undo = this.session.setAnswer(q, idx);
        this.save();
        this.render();
        if (undo) {
            this.showNotice(idx === q.correct ? 'Đúng rồi.' : 'Chưa đúng.', 'Hoàn tác', () => {
                undo();
                this.save();
                this.render();
            });
        }
        if (hadFocus) document.querySelector(`[data-question="${q.key}"] [data-option="${idx}"]`).focus({ preventScroll: true });

        const isStepDone = this.step.questions.every(item => this.isAnswered(item));
        // A recording sets the pace while it plays; otherwise answering moves the exam on.
        if (this.isExamRunning && isFirstAnswer && isStepDone && !this.audio.isPlaying && this.stepIdx + 1 < this.steps.length) {
            this.guardUntil = Infinity;
            this.advanceTimer = setTimeout(() => this.advance(), ADVANCE_DELAY_MS);
        }
    }

    toggleFlag() {
        const { questions } = this.step;
        const isOn = questions.some(q => this.isFlagged(q));
        const keys = new Set(this.store.flagged);
        questions.forEach(q => (isOn ? keys.delete(q.key) : keys.add(q.key)));
        this.store.flagged = [...keys];
        this.save();
        this.renderDock();
    }

    confirmSubmit() {
        const blanks = this.questions.filter(q => !this.isAnswered(q));
        openConfirm({
            title: 'Nộp bài?',
            desc: blanks.length === 0
                ? `Bạn đã trả lời đủ ${this.questions.length} câu.`
                : `Còn ${blanks.length}/${this.questions.length} câu chưa trả lời.`,
            confirmLabel: 'Nộp bài',
            onConfirm: () => this.submit(),
            alternative: blanks.length > 0 && { label: 'Đến câu chưa làm', onClick: () => this.openQuestion(blanks[0]) }
        });
    }

    submit() {
        this.stopTimer();
        clearTimeout(this.advanceTimer);
        this.hideNotice();
        this.guardUntil = 0;
        this.audio.pause();
        closeDialogs();
        this.session.submit();
        this.save();
        this.render();
        this.openList();
    }

    /* ---------- Notice: one short message with a way to act on it ---------- */

    showNotice(text, actionLabel, onAction) {
        clearTimeout(this.noticeTimer);
        byId('notice-text').textContent = text;
        const btn = byId('notice-action');
        btn.textContent = actionLabel;
        btn.onclick = () => {
            this.hideNotice();
            onAction();
        };
        byId('player-notice').classList.remove('hidden');
        this.noticeTimer = setTimeout(() => this.hideNotice(), NOTICE_MS);
    }

    hideNotice() {
        clearTimeout(this.noticeTimer);
        byId('player-notice').classList.add('hidden');
    }

    /* ---------- Rendering ---------- */

    render() {
        const { unit, questions } = this.step;
        const { context } = this;

        setSessionBar({
            title: this.title,
            action: this.isExamRunning ? { label: 'Nộp', onClick: () => this.confirmSubmit() } : null,
            onMenu: this.hasMenu() ? () => this.openMenu() : null
        });
        this.renderStatus();

        const stage = byId('player-stage');
        const stageHtml = unit.stage?.(context);
        stage.classList.toggle('hidden', !stageHtml);
        byId('player-body').dataset.layout = stageHtml ? 'split' : 'single';
        byId('player-body').classList.toggle('is-folded', this.isPanelFolded);
        const { scrollTop } = stage;
        stage.innerHTML = stageHtml
            ? `<div class="max-w-2xl mx-auto text-base leading-relaxed">${unit.hasVi ? this.scriptToggle('Bản dịch') : ''}${stageHtml}</div>`
            : '';
        stage.scrollTop = scrollTop;

        const panel = byId('player-panel');
        const panelTop = panel.scrollTop;
        panel.innerHTML = `
            <div class="max-w-2xl mx-auto ${questions.length > 1 ? 'space-y-3.5' : 'space-y-5'}">
                ${unit.figure ?? ''}
                ${questions.map(q => this.questionHtml(q, context)).join('')}
                ${unit.script && !this.isExamRunning ? `
                    <section>${this.scriptToggle('Lời thoại')}${this.isScriptShown() ? `<div class="space-y-1">${unit.script(context)}</div>` : ''}</section>
                ` : ''}
            </div>
        `;
        panel.scrollTop = panelTop;
        this.renderAudio();
        this.renderDock();
    }

    scriptToggle(label) {
        if (this.isExamRunning) return '';
        const isShown = this.isScriptShown();
        return `
            <button data-script aria-pressed="${isShown}" class="h-11 mb-2 px-3 rounded-xl border text-sm font-semibold ${isShown
                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">${isShown ? 'Ẩn' : 'Hiện'} ${label.toLowerCase()}</button>
        `;
    }

    questionHtml(q, context) {
        const isRevealed = this.isRevealed(q);
        const chosen = this.session.answerOf(q);
        const prompt = q.prompt(context);
        const isBlankAnswer = isRevealed && chosen === undefined;
        const isGrouped = this.step.questions.length > 1;
        const isPassage = q.part >= 6;
        const number = q.num && !q.source ? `<b class="mr-1.5 text-blue-700 dark:text-blue-400">${q.num}.</b>` : '';
        return `
            <section data-question="${q.key}" class="${isGrouped ? 'space-y-1.5' : 'space-y-2'}" aria-label="Câu ${this.labelOf(q)}">
                ${q.source ? `<div class="text-xs font-semibold text-slate-500 dark:text-slate-400">${q.source}</div>` : ''}
                <div data-heading class="flex items-start gap-2">
                    ${prompt || number ? `<h2 class="flex-1 min-w-0 text-base font-medium ${isGrouped ? 'leading-snug' : 'leading-relaxed'} text-slate-900 dark:text-white">${number}${prompt || (isRevealed ? '' : 'Chọn đáp án')}</h2>` : ''}
                    ${isPassage ? `<button data-fold aria-expanded="${!this.isPanelFolded}" class="md:hidden shrink-0 h-11 -my-2 -mr-2 px-2 text-sm font-semibold text-blue-700 dark:text-blue-400">${this.isPanelFolded
                        ? 'Đáp án <i class="fa-solid fa-chevron-up ml-0.5"></i>'
                        : 'Thu gọn <i class="fa-solid fa-chevron-down ml-0.5"></i>'}</button>` : ''}
                </div>
                ${isRevealed && q.vi ? `<p class="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${q.vi}</p>` : ''}
                ${q.isSpoken && !isRevealed ? this.letterTiles(q, chosen) : this.optionList(q, chosen, isRevealed)}
                ${isBlankAnswer ? '<p class="text-sm font-semibold text-amber-700 dark:text-amber-400">Bạn chưa trả lời câu này.</p>' : ''}
                ${isRevealed && q.explain ? `<div class="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-sm leading-relaxed text-slate-700 dark:text-slate-200">${q.explain()}</div>` : ''}
            </section>
        `;
    }

    letterTiles(q, chosen) {
        return `
            <div class="flex gap-2">
                ${q.options.map((_, idx) => `
                    <button data-option="${idx}" aria-pressed="${idx === chosen}" class="flex-1 h-14 rounded-xl border text-lg font-bold ${idx === chosen
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'}">${LETTERS[idx]}</button>
                `).join('')}
            </div>
        `;
    }

    optionList(q, chosen, isRevealed) {
        // Three questions share the screen here, so short options sit side by side.
        const isCompact = this.step.questions.length > 1 && !isRevealed;
        const isPaired = isCompact && q.options.every(({ en }) => en.length <= halfWidthChars());
        return `
            <div data-options class="grid ${isPaired ? 'grid-cols-2' : 'grid-cols-1'} ${isCompact ? 'gap-1' : 'gap-1.5'}">
                ${q.options.map(({ en, vi, note }, idx) => {
                    let cls = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900';
                    let badge = 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200';
                    let mark = LETTERS[idx];
                    if (isRevealed && idx === q.correct) {
                        cls = 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40';
                        badge = 'bg-emerald-700 text-white';
                        mark = '<i class="fa-solid fa-check" aria-label="Đáp án đúng"></i>';
                    } else if (isRevealed && idx === chosen) {
                        cls = 'border-rose-600 bg-rose-50 dark:bg-rose-950/40';
                        badge = 'bg-rose-600 text-white';
                        mark = '<i class="fa-solid fa-xmark" aria-label="Bạn chọn sai"></i>';
                    } else if (idx === chosen) {
                        cls = 'border-blue-600 bg-blue-50 dark:bg-blue-950/50';
                        badge = 'bg-blue-600 text-white';
                    }
                    return `
                        <button data-option="${idx}" aria-pressed="${idx === chosen}" ${isRevealed ? 'aria-disabled="true"' : ''} class="w-full min-h-[2.75rem] ${isCompact ? 'px-2 py-1 items-center gap-2' : 'px-2.5 py-2 items-start gap-2.5'} flex text-left rounded-xl border ${cls} ${isRevealed ? 'cursor-default select-text' : ''}">
                            <span class="w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-xs font-bold ${badge}">${mark}</span>
                            <span class="min-w-0 flex-1">
                                <span class="block ${isCompact ? 'text-[0.9375rem] leading-5' : 'text-base leading-6'} break-words text-slate-900 dark:text-white">${en}</span>
                                ${isRevealed && vi ? `<span class="block text-sm text-slate-600 dark:text-slate-300">${vi}</span>` : ''}
                                ${isRevealed && note ? `<span class="block mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">${note}</span>` : ''}
                            </span>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    /** Clock while the exam runs, the score afterwards, the running tally in practice. */
    renderStatus() {
        const { session } = this;
        const status = byId('session-status');
        let text = '';
        if (this.isExamRunning) {
            text = formatClock(Math.max(0, session.timer.left));
        } else if (session.isSubmitted) {
            text = session.result().score;
        } else {
            const answered = this.questions.filter(q => this.isAnswered(q));
            if (answered.length > 0) text = `Đúng ${answered.filter(q => !this.isWrong(q)).length}/${answered.length}`;
        }
        status.textContent = text;
        status.setAttribute('role', this.isExamRunning ? 'timer' : 'status');
        status.className = `text-sm font-bold tabular-nums whitespace-nowrap ${this.isExamRunning
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-emerald-700 dark:text-emerald-400'}`;
    }

    renderAudio() {
        const hasAudio = Boolean(this.unit?.audio);
        byId('player-audio').classList.toggle('hidden', !hasAudio);
        if (!hasAudio) return;
        const { value, label } = this.audio.progress();
        const { isPlaying } = this.audio;
        byId('audio-toggle').setAttribute('aria-label', isPlaying ? 'Tạm dừng' : 'Phát');
        byId('audio-icon').className = `fa-solid ${isPlaying ? 'fa-pause' : 'fa-play'}`;
        byId('audio-seek').value = value * 1000;
        byId('audio-time').textContent = label;
        const { isSynthetic } = this.audio;
        byId('audio-voice').classList.toggle('hidden', !isSynthetic);
        byId('audio-rewind').setAttribute('aria-label', isSynthetic ? 'Nghe lại câu trước' : 'Lùi 5 giây');
        byId('audio-rewind-seconds').classList.toggle('hidden', isSynthetic);
    }

    stepLabel() {
        const { questions } = this.step;
        const first = this.labelOf(questions[0]);
        return questions.length > 1 ? `${first}–${this.labelOf(questions.at(-1))}` : String(first);
    }

    renderDock() {
        const { questions } = this.step;
        const isLast = this.stepIdx === this.steps.length - 1;
        const isFlagged = questions.some(q => this.isFlagged(q));
        const labels = this.stepLabel();

        const flag = byId('dock-flag');
        flag.setAttribute('aria-pressed', isFlagged);
        flag.innerHTML = `<i class="${isFlagged ? 'fa-solid text-amber-500' : 'fa-regular'} fa-flag"></i>`;
        byId('dock-prev').disabled = this.stepIdx === 0;
        byId('dock-list-label').textContent = this.session.isNumbered ? `Câu ${labels}` : `Câu ${labels}/${this.questions.length}`;
        const next = byId('dock-next');
        let nextView = ['fa-chevron-right', 'Câu sau'];
        if (isLast) nextView = this.isExamRunning ? ['fa-paper-plane', 'Nộp bài'] : ['fa-check', 'Xong'];
        next.innerHTML = `<i class="fa-solid ${nextView[0]}"></i>`;
        next.setAttribute('aria-label', nextView[1]);
    }

    /* ---------- Sheets ---------- */

    /** Result box: after an exam is handed in, or at the end of a practice. */
    resultHtml() {
        const { session } = this;
        const answered = this.questions.filter(q => this.isAnswered(q));
        const wrong = answered.filter(q => this.isWrong(q));
        const { headline, lines } = session.isSubmitted ? session.result() : {
            headline: `Đúng ${answered.length - wrong.length}/${answered.length} câu đã làm`,
            lines: answered.length < this.questions.length ? [`Còn ${this.questions.length - answered.length} câu chưa làm`] : []
        };
        const due = session.countDue?.() ?? 0;
        const actions = [
            due > 0 && ['next-round', `Ôn lượt tiếp (còn ${due} câu)`],
            wrong.length > 0 && ['retry-wrong', `Làm lại ${wrong.length} câu sai`],
            ['leave', 'Về danh sách']
        ].filter(Boolean);
        return `
            <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200">
                <div class="text-base font-bold">${headline}</div>
                <div class="mt-1 text-sm grid grid-cols-2 gap-x-3">${lines.map(line => `<span>${line}</span>`).join('')}</div>
            </div>
            <div class="flex flex-wrap gap-2">
                ${actions.map(([action, label], i) => `<button data-action="${action}" class="${i === 0 ? BTN_PRIMARY : BTN_SECONDARY} flex-1 whitespace-nowrap">${label}</button>`).join('')}
            </div>
        `;
    }

    openList({ isFinished = this.session.isSubmitted } = {}) {
        const parts = [...new Set(this.questions.map(q => q.part))];
        const filters = [
            ['all', 'Tất cả', () => true],
            ['wrong', 'Sai', q => this.isWrong(q)],
            ['blank', 'Chưa làm', q => !this.isAnswered(q)],
            ['flagged', 'Đánh dấu', q => this.isFlagged(q)],
            ...(parts.length > 1 ? parts.map(part => [`p${part}`, `Part ${part}`, q => q.part === part]) : [])
        ].map(([key, label, test]) => ({ key, label, questions: this.questions.filter(test) }))
            .filter(({ key, questions }) => key === 'all' || questions.length > 0);
        const active = filters.find(({ key }) => key === this.filter) ?? filters[0];
        const current = new Set(this.step.questions);

        const cell = (q) => {
            const answer = this.session.answerOf(q);
            let state = ['bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700', 'chưa làm'];
            if (this.isWrong(q)) state = ['bg-rose-600 border-rose-600 text-white', 'sai'];
            else if (this.isRevealed(q) && answer !== undefined) state = ['bg-emerald-700 border-emerald-700 text-white', 'đúng'];
            else if (answer !== undefined) state = ['bg-blue-600 border-blue-600 text-white', 'đã trả lời'];
            const isFlagged = this.isFlagged(q);
            return `
                <button data-key="${q.key}" ${current.has(q) ? 'aria-current="true"' : ''} aria-label="Câu ${this.labelOf(q)}, ${state[1]}${isFlagged ? ', đã đánh dấu' : ''}" class="relative h-11 rounded-xl border text-sm font-bold tabular-nums ${state[0]} ${current.has(q) ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900' : ''}">
                    ${this.labelOf(q)}${isFlagged ? '<i class="fa-solid fa-flag absolute -top-1 -right-1 text-[0.6875rem] text-amber-500"></i>' : ''}
                </button>
            `;
        };
        const body = openSheet(isFinished ? 'Kết quả' : 'Danh sách câu', `
            ${isFinished ? this.resultHtml() : ''}
            <div class="sticky -top-4 z-10 -mx-4 px-4 py-2 flex gap-1.5 overflow-x-auto no-scrollbar bg-white dark:bg-slate-900">
                ${filters.map(({ key, label, questions }) => `
                    <button data-filter="${key}" aria-pressed="${key === active.key}" class="h-11 px-3 shrink-0 rounded-xl border text-sm font-semibold ${key === active.key
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">${label} <span class="tabular-nums">${questions.length}</span></button>
                `).join('')}
            </div>
            ${parts.map(part => {
                const questions = active.questions.filter(q => q.part === part);
                return questions.length === 0 ? '' : `
                    <section class="space-y-2">
                        ${parts.length > 1 ? `<h3 class="text-xs font-bold text-slate-500 dark:text-slate-400">Part ${part}</h3>` : ''}
                        <div class="grid grid-cols-6 gap-2">${questions.map(cell).join('')}</div>
                    </section>
                `;
            }).join('')}
        `);
        body.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
            this.filter = btn.dataset.filter;
            this.openList({ isFinished });
        }));
        body.querySelectorAll('[data-key]').forEach(btn => btn.addEventListener('click', () => {
            closeSheet();
            this.openQuestion(this.questions.find(q => q.key === btn.dataset.key));
        }));
        const actions = {
            'next-round': () => {
                this.store.review = null;
                this.onRestart();
            },
            'retry-wrong': () => this.onReview(this.questions.filter(q => this.isWrong(q)).map(q => q.key)),
            leave: this.onExit
        };
        body.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', actions[btn.dataset.action]));
        if (!isFinished) body.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    }

    hasMenu() {
        return Boolean(this.unit.audio || this.unit.pages || this.session.restart);
    }

    openMenu() {
        const { audio, unit, session } = this;
        const caption = (text) => `<div class="text-sm font-semibold text-slate-600 dark:text-slate-300">${text}</div>`;
        const isDeviceVoice = Boolean(unit.audio?.lines);
        const body = openSheet(this.title, `
            ${unit.audio ? `
                <div class="space-y-1.5">${caption('Tốc độ nghe')}${segmented('speed', SPEEDS, audio.speed)}</div>
                ${this.isExamRunning ? `
                    <label class="flex items-center justify-between gap-3 min-h-[2.75rem] text-sm font-medium cursor-pointer">
                        Tự sang câu khi nghe xong
                        <input id="menu-auto-next" type="checkbox" ${this.autoNext ? 'checked' : ''} class="w-5 h-5 accent-blue-600">
                    </label>
                ` : ''}
            ` : ''}
            ${audio.isSynthetic ? `
                <label class="block space-y-1.5">${caption('Giọng máy')}
                    <select id="menu-voice" class="${SELECT}">
                        <option value="">Tự chọn theo nhân vật</option>
                        ${audio.voices.map((v, idx) => `<option value="${idx}">${v.name} (${v.lang})</option>`).join('')}
                    </select>
                </label>
            ` : ''}
            <div class="space-y-2">
                ${isDeviceVoice ? `<button id="menu-file" class="${BTN_SECONDARY} w-full">${audio.fileUrl ? 'Dùng lại giọng máy' : 'Dùng file MP3 của bạn'}</button>` : ''}
                ${unit.pages ? `<button id="menu-pages" class="${BTN_SECONDARY} w-full">Xem trang đề gốc</button>` : ''}
                ${session.restart ? `<button id="menu-restart" class="${BTN_SECONDARY} w-full">Làm lại từ đầu</button>` : ''}
            </div>
        `);
        body.querySelectorAll('[data-speed]').forEach(btn => btn.addEventListener('click', () => {
            audio.setSpeed(Number(btn.dataset.speed));
            closeSheet();
        }));
        body.querySelector('#menu-auto-next')?.addEventListener('change', (e) => { this.autoNext = e.target.checked; });
        const voice = body.querySelector('#menu-voice');
        if (voice) {
            voice.value = audio.voiceIdx ?? '';
            voice.addEventListener('change', () => audio.setVoice(voice.value === '' ? null : Number(voice.value)));
        }
        body.querySelector('#menu-file')?.addEventListener('click', () => {
            closeSheet();
            if (audio.fileUrl) audio.useFile(null);
            else byId('audio-file').click();
        });
        body.querySelector('#menu-pages')?.addEventListener('click', () => this.openPages());
        body.querySelector('#menu-restart')?.addEventListener('click', () => openConfirm({
            title: 'Làm lại từ đầu?',
            desc: session.restart.message,
            confirmLabel: 'Làm lại',
            onConfirm: () => {
                session.restart.run();
                this.save();
                this.onRestart();
            }
        }));
    }

    openPages() {
        const body = openSheet('Trang đề gốc', `
            <p class="text-sm text-slate-600 dark:text-slate-300">Chạm vào trang để phóng to hoặc thu nhỏ.</p>
            <div class="-mx-4 overflow-x-auto bg-slate-200 dark:bg-slate-950">
                ${this.unit.pages.map(src => `<img src="${src}" alt="Trang đề gốc" class="block max-w-none bg-white cursor-zoom-in" style="width: 100%">`).join('')}
            </div>
        `);
        const frame = body.lastElementChild;
        frame.addEventListener('click', (e) => {
            const box = frame.getBoundingClientRect();
            const x = (e.clientX - box.left + frame.scrollLeft) / frame.scrollWidth;
            const isZoomed = frame.firstElementChild.style.width !== '100%';
            [...frame.children].forEach(img => { img.style.width = isZoomed ? '100%' : '220%'; });
            frame.scrollLeft = x * frame.scrollWidth - frame.clientWidth / 2;
        });
    }

    /* ---------- Input ---------- */

    bindControls() {
        const on = (id, type, handler) => byId(id).addEventListener(type, handler);
        on('audio-toggle', 'click', () => {
            this.isListening = !this.audio.isPlaying;
            this.audio.toggle();
        });
        on('audio-rewind', 'click', () => {
            this.isListening = true;
            this.audio.rewind();
        });
        // Recordings follow the thumb; the device voice restarts its line, so it waits for the release.
        ['input', 'change'].forEach(type => on('audio-seek', type, (e) => {
            if (this.audio.isSynthetic === (type === 'change')) this.audio.seek(e.target.value / 1000);
        }));
        on('audio-file', 'change', (e) => {
            if (e.target.files[0]) this.audio.useFile(e.target.files[0]);
            e.target.value = '';
        });
        on('dock-flag', 'click', () => this.toggleFlag());
        on('dock-prev', 'click', () => this.move(-1));
        on('dock-next', 'click', () => this.move(1));
        on('dock-list', 'click', () => this.openList());
        on('player-body', 'click', (e) => {
            const option = e.target.closest('[data-option]');
            const line = e.target.closest('[data-line]');
            if (option) this.answer(this.questionAt(option), Number(option.dataset.option));
            else if (line && this.audio.isSynthetic) this.audio.playLine(Number(line.dataset.line));
            else if (e.target.closest('[data-fold]')) {
                this.isPanelFolded = !this.isPanelFolded;
                this.render();
                byId('player-panel').querySelector('[data-fold]').focus({ preventScroll: true });
            } else if (e.target.closest('[data-script]')) {
                this.showScript.set(this.unit, !this.isScriptShown());
                this.render();
            }
        });
        this.bindSwipe(byId('player-body'));
    }

    questionAt(el) {
        const { question } = el.closest('[data-question]').dataset;
        return this.step.questions.find(q => q.key === question);
    }

    bindSwipe(el) {
        let start = null;
        el.addEventListener('touchstart', (e) => {
            const isScrollable = e.target.closest('[data-scroll-x]');
            // While pinch-zoomed, a one-finger drag pans the page.
            start = e.touches.length === 1 && !isScrollable && window.visualViewport.scale < 1.05
                ? { x: e.touches[0].clientX, y: e.touches[0].clientY, time: Date.now() }
                : null;
        }, { passive: true });
        el.addEventListener('touchend', (e) => {
            if (!start) return;
            const dx = e.changedTouches[0].clientX - start.x;
            const dy = e.changedTouches[0].clientY - start.y;
            const isSwipe = Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - start.time < 500;
            const next = this.stepIdx + (dx < 0 ? 1 : -1);
            if (isSwipe && next >= 0 && next < this.steps.length) this.goTo(next);
        }, { passive: true });
    }

    handleKey(e) {
        if (!this.session) return;
        const key = e.key.toLowerCase();
        const letter = key.length === 1 ? Math.max('abcd'.indexOf(key), '1234'.indexOf(key)) : -1;
        if (key === 'arrowright') this.move(1);
        else if (key === 'arrowleft') this.move(-1);
        else if (key === 'f') this.toggleFlag();
        else if (key === ' ' && this.unit.audio && e.target.tagName !== 'BUTTON') {
            e.preventDefault();
            byId('audio-toggle').click();
        } else if (letter >= 0) {
            const q = this.step.questions.find(item => !this.isAnswered(item)) ?? this.step.questions[0];
            if (letter < q.options.length) this.answer(q, letter);
        }
    }
}
