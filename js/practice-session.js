import { AudioPlayer } from './audio-player.js?v=20261231a';
import { renderPracticeQuestionCard, renderReadingGroup, renderTestResult, updateAudioControlsUI } from './renderer-practice.js?v=20261231a';
import { savedSelection, shuffleList, shuffleOptions, toDisplayedIndex, toOriginalIndex, withOrder } from './question-bank.js?v=20261231a';
import { formatClock } from './ets-attempts.js?v=20261231a';
import { routeTitle } from './routes.js?v=20261231a';
import { BTN_SECONDARY, SELECT, closeDialogs, closeSheet, openConfirm, openSheet, segmented, setSessionBar, setSessionTimer } from './ui.js?v=20261231a';

const MINI_SECONDS = 900;
const SPEECH_RATES = [[0.8, '0.8x'], [0.95, '1x'], [1.15, '1.15x']];

const byId = (id) => document.getElementById(id);

/** Draw the questions of a mini test and save it, so it survives leaving the screen or a reload. */
export function createMini(store, bank, set) {
    const part = (n) => bank.select({ part: n }, store);
    let questions;
    if (set === 'mini_mix') {
        questions = [
            ...part(1).slice(0, 3), ...part(2).slice(0, 6), ...part(3).slice(0, 3), ...part(4).slice(0, 3),
            ...shuffleList(part(5)).slice(0, 10)
        ];
    } else if (set === 'random') {
        questions = shuffleList(part(5)).slice(0, 30);
    } else {
        questions = bank.select({ part: 5, set: Number(set) }, store);
    }
    store.mini = {
        items: questions.map(q => ({ id: q.id, order: shuffleOptions(q).order })),
        answers: {},
        index: 0,
        secondsLeft: MINI_SECONDS
    };
}

/** Question cards: practice by Part, review of wrong or flagged questions, and the mini test. */
export class PracticeSession {
    constructor({ store, saveStore, bank, onExit }) {
        this.store = store;
        this.saveStore = saveStore;
        this.bank = bank;
        this.onExit = onExit;
        this.timer = null;
        this.state = { mode: 'practice', filteredQuestions: [], currentIndex: 0 };
        this.audioPlayer = new AudioPlayer({
            onStateChange: () => {
                updateAudioControlsUI(this.audioPlayer, this.question);
                this.bindTranscriptLines();
            }
        });
        this.audioPlayer.initVoices();
        this.bindControls();
    }

    get question() {
        return this.state.filteredQuestions[this.state.currentIndex];
    }

    save() {
        this.saveStore(this.store);
    }

    start(mode, questions, userAnswers, index) {
        this.state = {
            mode,
            filteredQuestions: questions,
            currentIndex: index,
            userAnswers,
            flaggedIds: new Set(this.store.flagged),
            revealedScripts: new Set(),
            testSubmitted: false
        };
        this.showOnly('workspace-container');
        this.render();
    }

    showOnly(containerId) {
        ['workspace-container', 'reading-json-split-container', 'result-container'].forEach(id => {
            byId(id).classList.toggle('hidden', id !== containerId);
        });
        byId('mobile-bottom-bar').classList.toggle('hidden', containerId !== 'workspace-container');
        window.scrollTo(0, 0);
    }

    /** Returns false when the route has no questions, e.g. every wrong answer was already fixed. */
    openPractice(route) {
        const picked = this.bank.select(route, this.store);
        if (picked.length === 0) return false;

        const hasAudio = picked.some(q => q.part <= 4);
        setSessionBar({ title: routeTitle(route), onMenu: hasAudio ? () => this.openAudioMenu() : null });
        if (route.part >= 6) {
            this.openReadingGroup(this.bank.readingGroup(route.part));
            return true;
        }

        const questions = picked.map(shuffleOptions);
        const answers = {};
        // Wrong and flagged questions are there to be tried again, so they start unanswered.
        if (route.source === 'bank') {
            for (const q of questions) {
                const selected = savedSelection(q, this.store.history[q.id]);
                if (selected !== undefined) answers[q.id] = selected;
            }
        }
        const firstOpen = questions.findIndex(q => answers[q.id] === undefined);
        this.start('practice', questions, answers, Math.max(0, firstOpen));
        return true;
    }

    openReadingGroup(rawGroup) {
        const group = { ...rawGroup, questions: rawGroup.questions.map(shuffleOptions) };
        this.state = { mode: 'reading', filteredQuestions: [], currentIndex: 0 };
        this.showOnly('reading-json-split-container');
        const render = () => renderReadingGroup({
            group,
            selectionOf: (q) => savedSelection(q, this.store.history[q.id]),
            onSelect: (q, idx) => {
                this.record(q, idx);
                this.save();
                render();
            }
        });
        render();
    }

    openMini() {
        const { mini } = this.store;
        const questions = mini.items.map(({ id, order }) => withOrder(this.bank.byId.get(String(id)), order));
        const answers = {};
        for (const q of questions) {
            if (q.id in mini.answers) answers[q.id] = toDisplayedIndex(q, mini.answers[q.id]);
        }
        setSessionBar({
            title: 'Mini test',
            timer: true,
            action: { label: 'Nộp', onClick: () => this.confirmSubmit() },
            onMenu: questions.some(q => q.part <= 4) ? () => this.openAudioMenu() : null
        });
        setSessionTimer(formatClock(mini.secondsLeft));
        this.timer = setInterval(() => {
            mini.secondsLeft--;
            setSessionTimer(formatClock(Math.max(0, mini.secondsLeft)));
            if (mini.secondsLeft % 10 === 0) this.save();
            if (mini.secondsLeft <= 0) this.submitMini();
        }, 1000);
        this.start('test', questions, answers, mini.index);
    }

    close() {
        clearInterval(this.timer);
        this.timer = null;
        this.audioPlayer.clearCustomMp3();
        this.audioPlayer.setQuestion(null);
        if (this.store.mini) this.save();
    }

    record(q, idx) {
        this.store.history[q.id] = { choice: toOriginalIndex(q, idx), correct: idx === q.correct };
    }

    selectOption(idx) {
        const { question: q, state } = this;
        if (state.testSubmitted) return;
        state.userAnswers[q.id] = idx;
        if (state.mode === 'test') this.store.mini.answers[q.id] = toOriginalIndex(q, idx);
        else this.record(q, idx);
        this.save();
        this.render();
    }

    goTo(index) {
        if (index < 0 || index >= this.state.filteredQuestions.length) return;
        this.audioPlayer.stop();
        this.state.currentIndex = index;
        if (this.state.mode === 'test' && !this.state.testSubmitted) this.store.mini.index = index;
        this.render();
        window.scrollTo(0, 0);
    }

    render() {
        const { question } = this;
        if (this.audioPlayer.currentQuestion !== question) this.audioPlayer.setQuestion(question);
        renderPracticeQuestionCard({
            state: this.state,
            baseData: this.bank.raw,
            audioPlayer: this.audioPlayer,
            onSelectOption: (idx) => this.selectOption(idx),
            onNavigate: (delta) => this.goTo(this.state.currentIndex + delta),
            onConfirmSubmit: () => this.confirmSubmit(),
            onFinish: this.onExit
        });
        this.bindTranscriptLines();
    }

    toggleFlag() {
        const id = String(this.question.id);
        const { flaggedIds } = this.state;
        if (!flaggedIds.delete(id)) flaggedIds.add(id);
        this.store.flagged = [...flaggedIds];
        this.save();
        this.render();
    }

    toggleScript() {
        const { revealedScripts } = this.state;
        if (!revealedScripts.delete(this.question.id)) revealedScripts.add(this.question.id);
        this.render();
    }

    confirmSubmit() {
        const total = this.state.filteredQuestions.length;
        const answered = Object.keys(this.state.userAnswers).length;
        openConfirm('Nộp bài?', `Bạn đã trả lời ${answered}/${total} câu.`, () => this.submitMini());
    }

    submitMini() {
        clearInterval(this.timer);
        this.timer = null;
        this.audioPlayer.stop();
        closeDialogs();

        const { state, store } = this;
        const elapsed = MINI_SECONDS - Math.max(0, store.mini.secondsLeft);
        state.testSubmitted = true;
        for (const q of state.filteredQuestions) {
            if (state.userAnswers[q.id] !== undefined) this.record(q, state.userAnswers[q.id]);
        }
        store.mini = null;
        this.save();

        setSessionBar({ title: 'Kết quả mini test' });
        renderTestResult({
            questions: state.filteredQuestions,
            userAnswers: state.userAnswers,
            topicNames: this.bank.raw.TOPIC_NAMES,
            elapsed: formatClock(elapsed)
        });
        this.showOnly('result-container');
    }

    openPalette() {
        const { state } = this;
        const body = openSheet('Danh sách câu hỏi', `
            <div class="grid grid-cols-5 sm:grid-cols-6 gap-2">
                ${state.filteredQuestions.map((q, idx) => {
                    const answer = state.userAnswers[q.id];
                    const isRevealed = answer !== undefined && (state.mode === 'practice' || state.testSubmitted);
                    let cls = 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
                    if (isRevealed) cls = answer === q.correct ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white';
                    else if (answer !== undefined) cls = 'bg-blue-600 text-white';
                    const isCurrent = idx === state.currentIndex;
                    return `
                        <button data-jump="${idx}" ${isCurrent ? 'aria-current="true"' : ''} class="relative h-11 rounded-xl text-sm font-bold ${cls} ${isCurrent ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900' : ''}">
                            ${idx + 1}${state.flaggedIds.has(String(q.id)) ? '<i class="fa-solid fa-flag absolute top-1 right-1 text-[9px] text-amber-400" aria-label="Đã đánh dấu"></i>' : ''}
                        </button>
                    `;
                }).join('')}
            </div>
        `);
        body.querySelectorAll('[data-jump]').forEach(btn => btn.addEventListener('click', () => {
            closeSheet();
            this.goTo(Number(btn.dataset.jump));
        }));
    }

    openAudioMenu() {
        const { audioPlayer } = this;
        const label = 'text-xs font-semibold text-slate-500 dark:text-slate-400';
        const body = openSheet('Tùy chọn nghe', `
            <div class="space-y-1.5"><div class="${label}">Tốc độ đọc</div>${segmented('rate', SPEECH_RATES, audioPlayer.rate, { wide: true })}</div>
            <label class="block space-y-1.5"><span class="${label}">Giọng đọc</span>
                <select id="voice-select" class="${SELECT}">
                    <option value="auto_neural">Tự động</option>
                    ${audioPlayer.availableVoices.map((v, idx) => `<option value="${idx}">${v.name} (${v.lang})</option>`).join('')}
                </select>
            </label>
            <button id="pick-mp3" class="${BTN_SECONDARY} w-full"><i class="fa-solid fa-file-audio mr-1.5"></i>Dùng file MP3 của bạn</button>
        `);
        body.querySelector('#voice-select').value = audioPlayer.selectedVoiceMode;
        body.querySelector('#voice-select').addEventListener('change', (e) => audioPlayer.setVoiceMode(e.target.value));
        body.querySelectorAll('[data-rate]').forEach(btn => btn.addEventListener('click', () => {
            audioPlayer.setRate(Number(btn.dataset.rate));
            closeSheet();
        }));
        body.querySelector('#pick-mp3').addEventListener('click', () => {
            closeSheet();
            byId('custom-mp3-input').click();
        });
    }

    bindTranscriptLines() {
        document.querySelectorAll('[data-audio-line], [data-play-line]').forEach(el => {
            el.onclick = () => this.audioPlayer.playSingleLine(Number(el.dataset.audioLine ?? el.dataset.playLine));
        });
    }

    bindControls() {
        const on = (id, handler, type = 'click') => byId(id).addEventListener(type, handler);
        on('btn-play-audio', () => this.audioPlayer.toggle());
        on('btn-audio-prev', () => this.audioPlayer.stepLine(-1));
        on('btn-audio-next', () => this.audioPlayer.stepLine(1));
        on('btn-audio-restart', () => this.audioPlayer.restart());
        on('custom-mp3-input', (e) => this.audioPlayer.loadCustomMp3File(e.target.files?.[0]), 'change');
        on('btn-clear-mp3', () => this.audioPlayer.clearCustomMp3());
        on('btn-toggle-script', () => this.toggleScript());
        on('btn-flag', () => this.toggleFlag());
        ['btn-prev', 'mob-btn-prev'].forEach(id => on(id, () => this.goTo(this.state.currentIndex - 1)));
        ['btn-palette-desktop', 'btn-palette-mobile'].forEach(id => on(id, () => this.openPalette()));
        on('btn-review-test', () => {
            this.showOnly('workspace-container');
            this.goTo(0);
        });
        on('btn-leave-result', () => this.onExit());
    }

    handleKey(e) {
        const q = this.question;
        if (!q || !byId('result-container').classList.contains('hidden')) return;
        if (e.code === 'Space' && q.part <= 4) {
            e.preventDefault();
            this.audioPlayer.toggle();
        } else if (e.key === 'ArrowRight') {
            this.goTo(this.state.currentIndex + 1);
        } else if (e.key === 'ArrowLeft') {
            this.goTo(this.state.currentIndex - 1);
        } else {
            const idx = '1234'.includes(e.key) ? '1234'.indexOf(e.key) : 'abcd'.indexOf(e.key.toLowerCase());
            if (idx >= 0 && idx < q.options.length) this.selectOption(idx);
        }
    }
}
