import { bindDocStageGestures, bindOmrRows, formatAudioTime, releaseWakeLock, requestWakeLock } from './ets-shared.js?v=20261231a';
import {
    KINDS, PART_RANGES, SECTION_RANGES,
    countAnswers, formatClock, getAttempt, gradeAttempt, secondsLeft, startAttempt
} from './ets-attempts.js?v=20261231a';
import { loadLcTest, renderTranscriptText } from './lc-transcript.js?v=20261231a';
import { groupIndexOfQuestion, groupIndexOnPage, loadRcTest, renderTranslationText } from './rc-translation.js?v=20261231a';
import { scrollToQuestion } from './parallel-text.js?v=20261231a';
import { routeTitle } from './routes.js?v=20261231a';
import { BTN_SECONDARY, bindDialog, closeDialogs, closeSheet, openConfirm, openSheet, segmented, setSessionBar, setSessionTimer } from './ui.js?v=20261231a';

const LETTERS = ['A', 'B', 'C', 'D'];
const ZOOMS = [[100, 'Vừa màn hình'], [150, '150%'], [175, '175%']];
const SPEEDS = [[0.85, '0.85x'], [1, '1x'], [1.15, '1.15x']];
const ICON_BTN = 'w-11 h-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold disabled:opacity-35 flex items-center justify-center';

const byId = (id) => document.getElementById(id);
const sectionOf = (qNum) => (qNum <= 100 ? 'lc' : 'rc');
const partOf = (qNum) => Number(Object.keys(PART_RANGES).find(part => qNum <= PART_RANGES[part][1]));
const lettersOf = (qNum) => (partOf(qNum) === 2 ? LETTERS.slice(0, 3) : LETTERS);

function bubbleClass(letter, { chosen, correct, revealed }) {
    if (revealed && letter === correct) return 'border-emerald-600 bg-emerald-600 text-white';
    if (letter === chosen) return revealed ? 'border-rose-600 bg-rose-600 text-white' : 'border-blue-600 bg-blue-600 text-white';
    return revealed
        ? 'border-slate-200/70 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400'
        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400';
}

/**
 * One ETS test on screen: Listening, Reading, or both (Full), as a timed exam or as
 * question-by-question practice. `q` is the current question; the page, the audio track and
 * the text view all follow from it, while `pages` lets the reader leaf through the scan freely.
 */
export class EtsSession {
    constructor({ container, store, saveStore }) {
        this.container = container;
        this.store = store;
        this.saveStore = saveStore;
        this.metas = { lc: [], rc: [] };
        this.loaded = new Map();
        this.openToken = 0;

        this.zoom = 100;
        this.autoAdvance = true;
        this.playbackRate = 1;
        this.timer = null;

        this.audio = new Audio();
        this.audio.preload = 'none';
        this.bindAudio();
        window.matchMedia('(min-width: 768px)').addEventListener('change', () => this.closeOmr());
    }

    setManifest({ etsLcTests, etsRcTests }) {
        this.metas = { lc: etsLcTests, rc: etsRcTests };
    }

    async loadSection(section, testNum) {
        const key = `${section}-${testNum}`;
        if (!this.loaded.has(key)) {
            const meta = this.metas[section].find(t => t.testNumber === testNum);
            this.loaded.set(key, await (section === 'lc' ? loadLcTest(meta) : loadRcTest(meta)));
        }
        return this.loaded.get(key);
    }

    /** Open a started attempt; `route` is an ETS route (see routes.js). */
    async open(route) {
        const token = ++this.openToken;
        this.route = route;
        this.kind = KINDS[route.kind];
        this.attempt = getAttempt(this.store, route);
        this.tests = null;
        setSessionBar({ title: routeTitle(route) });
        this.container.innerHTML = '<p class="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Đang tải đề...</p>';

        const tests = {};
        try {
            await Promise.all(this.kind.sections.map(async (section) => {
                tests[section] = await this.loadSection(section, route.testNum);
            }));
        } catch (err) {
            if (token !== this.openToken) return;
            console.error(err);
            this.container.innerHTML = '<p class="p-8 text-center text-sm text-rose-600 dark:text-rose-400">Không tải được đề. Kiểm tra mạng rồi mở lại.</p>';
            return;
        }
        if (token !== this.openToken) return;

        this.tests = tests;
        this.correctAnswers = Object.assign({}, ...Object.values(tests).map(t => t.answers));
        this.showText = { lc: false, rc: false };
        this.filter = route.part ? `p${route.part}` : 'all';
        this.pages = { lc: 1, rc: 1 };
        this.trackIdx = 0;
        this.placeAt(this.initialQuestion());
        this.startTimerIfRunning();
        this.render();
    }

    close() {
        this.openToken++;
        this.stopTimer();
        this.closeOmr();
        this.audio.pause();
        releaseWakeLock();
        if (this.tests) this.save();
        this.tests = null;
        this.container.innerHTML = '';
    }

    save() {
        this.saveStore(this.store);
    }

    initialQuestion() {
        const { sections } = this.kind;
        const [min, max] = this.route.part
            ? PART_RANGES[this.route.part]
            : [SECTION_RANGES[sections[0]][0], SECTION_RANGES[sections.at(-1)][1]];
        const { lastQ, answers } = this.attempt;
        if (lastQ >= min && lastQ <= max) return lastQ;
        for (let q = min; q <= max; q++) {
            if (!answers[q]) return q;
        }
        return min;
    }

    /* ---------- State derived from the attempt ---------- */

    get isDone() {
        return this.attempt.submitted;
    }

    get isExamRunning() {
        return !this.route.practice && !this.isDone;
    }

    get section() {
        return sectionOf(this.q);
    }

    get isTextView() {
        return this.showText[this.section] && !this.isExamRunning;
    }

    isRevealed(qNum) {
        return this.isDone || (this.route.practice && Boolean(this.attempt.answers[qNum]));
    }

    questionState(qNum) {
        return {
            chosen: this.attempt.answers[qNum],
            correct: this.correctAnswers[qNum],
            revealed: this.isRevealed(qNum)
        };
    }

    trackOf(qNum) {
        return this.tests.lc.tracks.findIndex(t => t.questions.includes(qNum));
    }

    /** Zero-based position and length of what the doc pane pages through. */
    docPosition() {
        if (this.section === 'lc') {
            return this.isTextView
                ? { index: this.trackIdx, total: this.tests.lc.tracks.length }
                : { index: this.pages.lc - 1, total: this.tests.lc.pages.length };
        }
        const { translation, pages } = this.tests.rc;
        return this.isTextView
            ? { index: groupIndexOfQuestion(translation, this.q), total: translation.length }
            : { index: this.pages.rc - 1, total: pages.length };
    }

    /* ---------- Timer ---------- */

    startTimerIfRunning() {
        this.stopTimer();
        if (!this.isExamRunning) return;
        let left = secondsLeft(this.route.kind, this.attempt);
        setSessionTimer(formatClock(left));
        this.timer = setInterval(() => {
            left--;
            this.attempt.elapsedSeconds = this.kind.minutes * 60 - left;
            setSessionTimer(formatClock(left));
            if (left % 10 === 0) this.save();
            if (left <= 0) this.submit();
        }, 1000);
    }

    stopTimer() {
        clearInterval(this.timer);
        this.timer = null;
    }

    /* ---------- Moving around ---------- */

    /** Point every piece of position state at a question, without rendering. */
    placeAt(qNum) {
        this.q = qNum;
        this.attempt.lastQ = qNum;
        if (sectionOf(qNum) === 'lc') {
            this.trackIdx = this.trackOf(qNum);
            this.pages.lc = this.tests.lc.tracks[this.trackIdx].page;
            this.loadTrack();
        } else {
            const { translation } = this.tests.rc;
            this.pages.rc = translation[groupIndexOfQuestion(translation, qNum)].page;
        }
    }

    /** Go to a question the user picked: its page and, for Listening, its track. */
    openQuestion(qNum, autoPlay = false) {
        this.closeOmr();
        if (sectionOf(qNum) !== this.section) {
            this.audio.pause();
            if (this.filter.startsWith('p')) this.filter = 'all';
            this.placeAt(qNum);
            this.render();
        } else {
            this.placeAt(qNum);
            this.renderPosition();
        }
        if (autoPlay && this.section === 'lc') this.play();
        if (this.isTextView) scrollToQuestion('ets-doc-stage', qNum, this.section === 'lc' ? 'nearest' : 'center');
    }

    /** Move the current question along while answering; a track in progress is never cut off. */
    focusQuestion(qNum) {
        const { audio } = this;
        const idle = audio.paused && (this.isTextView || audio.ended || audio.currentTime === 0);
        if (this.section === 'lc' ? idle : !this.isSameGroup(this.q, qNum)) {
            this.placeAt(qNum);
        } else {
            this.q = qNum;
            this.attempt.lastQ = qNum;
        }
        this.renderPosition();
        if (this.isTextView) scrollToQuestion('ets-doc-stage', qNum, 'nearest');
    }

    isSameGroup(a, b) {
        const { translation } = this.tests.rc;
        return groupIndexOfQuestion(translation, a) === groupIndexOfQuestion(translation, b);
    }

    stepQuestion(delta) {
        const [min, max] = SECTION_RANGES[this.section];
        const next = this.q + delta;
        if (next >= min && next <= max) this.focusQuestion(next);
    }

    selectTrack(idx, autoPlay) {
        const track = this.tests.lc.tracks[idx];
        if (!track) return;
        this.placeAt(track.questions.includes(this.q) ? this.q : track.questions[0]);
        this.renderPosition();
        if (autoPlay) this.play();
    }

    stepPage(delta) {
        const { index, total } = this.docPosition();
        const next = index + delta;
        if (next < 0 || next >= total) return;

        if (this.section === 'lc') {
            if (this.isTextView) {
                this.selectTrack(next, !this.audio.paused);
                return;
            }
            const firstTrack = this.tests.lc.tracks.findIndex(t => t.page === next + 1);
            const isUntouched = this.audio.paused && this.audio.currentTime === 0;
            if (isUntouched && firstTrack >= 0) this.placeAt(this.tests.lc.tracks[firstTrack].questions[0]);
            this.pages.lc = next + 1;
        } else {
            const { translation } = this.tests.rc;
            const groupIdx = this.isTextView ? next : groupIndexOnPage(translation, next + 1);
            if (groupIdx !== groupIndexOfQuestion(translation, this.q)) this.placeAt(translation[groupIdx].questions[0].q);
            if (!this.isTextView) this.pages.rc = next + 1;
        }
        this.renderPosition();
    }

    handleKey(e) {
        if (!this.tests) return;
        if (e.key === 'ArrowRight' || e.key === ']') this.stepPage(1);
        else if (e.key === 'ArrowLeft' || e.key === '[') this.stepPage(-1);
    }

    /* ---------- Answering ---------- */

    selectAnswer(qNum, letter, { advance = false } = {}) {
        if (this.isDone) {
            if (this.isTextView) this.openQuestion(qNum);
            return;
        }
        this.attempt.answers[qNum] = letter;
        const isLast = qNum === SECTION_RANGES[this.section][1];
        // Practice stays on the question so its result can be read; the exam moves on.
        if (advance && !this.route.practice && !isLast) this.focusQuestion(qNum + 1);
        else if (this.isTextView) this.focusQuestion(qNum);
        else {
            this.renderOmr();
            this.renderDock();
        }
        this.save();
    }

    submit() {
        this.stopTimer();
        this.audio.pause();
        closeDialogs();
        const { score } = gradeAttempt(this.route.kind, this.attempt.answers, this.correctAnswers);
        const { bestKey } = this.kind;
        this.attempt.submitted = true;
        this.attempt[bestKey] = Math.max(this.attempt[bestKey] ?? 0, score);
        this.save();
        this.closeOmr();
        this.render();
        this.openOmr();
    }

    confirmSubmit() {
        openConfirm(
            'Nộp bài?',
            `Bạn đã trả lời ${countAnswers(this.attempt)}/${this.kind.total} câu. Sau khi nộp sẽ có điểm, đáp án và phần giải thích.`,
            () => this.submit()
        );
    }

    confirmRestart() {
        openConfirm(
            'Làm lại từ đầu?',
            this.route.practice
                ? 'Mọi đáp án đã chấm của đề này trong mục Luyện tập sẽ bị xóa.'
                : 'Mọi đáp án của lần làm này sẽ bị xóa. Điểm cao nhất vẫn được giữ lại.',
            () => {
                closeSheet();
                this.audio.pause();
                this.attempt = startAttempt(this.store, this.route);
                this.showText = { lc: false, rc: false };
                this.placeAt(this.initialQuestion());
                this.save();
                this.startTimerIfRunning();
                this.render();
            }
        );
    }

    /* ---------- Audio ---------- */

    bindAudio() {
        const { audio } = this;
        ['loadedmetadata', 'timeupdate', 'emptied'].forEach(type => audio.addEventListener(type, () => this.renderAudioProgress()));
        audio.addEventListener('play', () => {
            requestWakeLock(audio);
            this.renderPlayIcon();
        });
        audio.addEventListener('pause', () => {
            releaseWakeLock();
            this.renderPlayIcon();
        });
        audio.addEventListener('ended', () => {
            if (this.tests && this.autoAdvance) this.selectTrack(this.trackIdx + 1, true);
        });
    }

    loadTrack() {
        const { audio } = this.tests.lc.tracks[this.trackIdx];
        if (this.audio.getAttribute('src') === audio) return;
        this.audio.src = audio;
        this.audio.playbackRate = this.playbackRate;
    }

    play() {
        this.audio.play().catch(() => {});
    }

    togglePlay() {
        if (!this.audio.paused) {
            this.audio.pause();
            return;
        }
        const { page } = this.tests.lc.tracks[this.trackIdx];
        if (!this.isTextView && this.pages.lc !== page) {
            this.pages.lc = page;
            this.renderDoc();
        }
        this.play();
    }

    /* ---------- Rendering ---------- */

    render() {
        const isLc = this.section === 'lc';
        this.renderBar();
        this.container.innerHTML = `
            ${isLc ? `
                <div class="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    <div class="max-w-7xl mx-auto px-2 sm:px-4 py-1 flex items-center gap-1.5">
                        <button id="ets-track-prev" class="${ICON_BTN} border-transparent dark:border-transparent" aria-label="Đoạn nghe trước"><i class="fa-solid fa-backward-step"></i></button>
                        <button id="ets-play" class="w-11 h-11 shrink-0 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center" aria-label="Phát"><i class="fa-solid fa-play"></i></button>
                        <button id="ets-track-next" class="${ICON_BTN} border-transparent dark:border-transparent" aria-label="Đoạn nghe tiếp"><i class="fa-solid fa-forward-step"></i></button>
                        <span id="ets-track-label" class="text-xs font-bold whitespace-nowrap"></span>
                        <input id="ets-seek" type="range" min="0" max="1000" value="0" aria-label="Tua audio" class="flex-1 min-w-0 h-11 accent-blue-600 cursor-pointer">
                        <span id="ets-time" class="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap"></span>
                    </div>
                </div>
            ` : ''}
            <div class="flex-1 min-h-0 w-full max-w-7xl mx-auto flex md:gap-3 md:p-3">
                <section class="flex-1 min-w-0 flex flex-col md:rounded-2xl md:border border-slate-200 dark:border-slate-800 overflow-hidden" aria-label="Nội dung đề">
                    <div id="ets-doc-toolbar" class="hidden md:flex items-center justify-between gap-2 p-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800"></div>
                    <div class="relative flex-1 min-h-0">
                        <div id="ets-doc-stage" class="ets-page-stage absolute inset-0 overflow-auto bg-slate-200/70 dark:bg-slate-950 p-1.5 sm:p-4 pb-16 md:pb-4"></div>
                        <div id="ets-pager" class="md:hidden absolute bottom-2 inset-x-0 flex justify-center pointer-events-none"></div>
                    </div>
                </section>
                <dialog id="ets-omr" class="sheet omr-pane bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100" aria-label="Phiếu trả lời">
                    <div id="ets-omr-header" class="shrink-0 p-3 border-b border-slate-200 dark:border-slate-800 space-y-2"></div>
                    <div id="ets-omr-list" class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3 space-y-1.5"></div>
                </dialog>
            </div>
            <nav id="ets-dock" class="md:hidden shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2 pt-2 pb-safe flex items-center gap-1.5" aria-label="Trả lời câu hiện tại"></nav>
        `;

        bindDialog(byId('ets-omr'));
        bindDocStageGestures({
            stageEl: byId('ets-doc-stage'),
            getZoom: () => (this.isTextView ? 100 : this.zoom),
            onSetZoom: (zoom) => this.setZoom(zoom),
            onStepPage: (delta) => this.stepPage(delta)
        });
        if (isLc) {
            byId('ets-track-prev').addEventListener('click', () => this.selectTrack(this.trackIdx - 1, true));
            byId('ets-track-next').addEventListener('click', () => this.selectTrack(this.trackIdx + 1, true));
            byId('ets-play').addEventListener('click', () => this.togglePlay());
            byId('ets-seek').addEventListener('input', (e) => {
                if (this.audio.duration > 0) this.audio.currentTime = (e.target.value / 1000) * this.audio.duration;
            });
            this.renderPlayIcon();
            this.renderAudioProgress();
        }
        this.docKey = null;
        this.renderPosition();
    }

    renderBar() {
        const { route, section } = this;
        const tabs = [];
        if (route.kind === 'full') tabs.push(segmented('section', [['lc', 'Nghe'], ['rc', 'Đọc']], section));
        if (!this.isExamRunning) {
            const label = section === 'lc' ? 'Transcript' : '<span class="sm:hidden">Dịch</span><span class="hidden sm:inline">Dịch và giải thích</span>';
            tabs.push(segmented('view', [['scan', 'Đề'], ['text', label]], this.isTextView ? 'text' : 'scan'));
        }
        setSessionBar({
            title: routeTitle(route),
            compactTitle: route.kind === 'full',
            tabs: tabs.join(''),
            timer: this.isExamRunning,
            action: this.isExamRunning ? { label: 'Nộp', onClick: () => this.confirmSubmit() } : null,
            onMenu: () => this.openMenu()
        });
        byId('session-tabs').querySelectorAll('[data-section]').forEach(btn => btn.addEventListener('click', () => {
            if (btn.dataset.section === this.section) return;
            const [min, max] = SECTION_RANGES[btn.dataset.section];
            let target = min;
            while (target < max && this.attempt.answers[target]) target++;
            this.openQuestion(this.isDone ? min : target);
        }));
        byId('session-tabs').querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
            this.showText[this.section] = btn.dataset.view === 'text';
            this.renderBar();
            this.renderPosition();
            if (this.isTextView) scrollToQuestion('ets-doc-stage', this.q, 'nearest');
        }));
    }

    /** Refresh everything that depends on the current question. */
    renderPosition() {
        if (this.section === 'lc') {
            const { tracks } = this.tests.lc;
            byId('ets-track-label').textContent = tracks[this.trackIdx].label;
            byId('ets-track-prev').disabled = this.trackIdx === 0;
            byId('ets-track-next').disabled = this.trackIdx === tracks.length - 1;
        }
        this.renderDoc();
        this.renderOmr();
        this.renderDock();
    }

    renderPlayIcon() {
        const btn = byId('ets-play');
        if (!btn) return;
        btn.innerHTML = `<i class="fa-solid ${this.audio.paused ? 'fa-play' : 'fa-pause'}"></i>`;
        btn.setAttribute('aria-label', this.audio.paused ? 'Phát' : 'Tạm dừng');
    }

    renderAudioProgress() {
        const seek = byId('ets-seek');
        if (!seek) return;
        const { currentTime, duration } = this.audio;
        seek.value = duration > 0 ? (currentTime / duration) * 1000 : 0;
        byId('ets-time').textContent = duration > 0 ? `${formatAudioTime(currentTime)}/${formatAudioTime(duration)}` : '0:00';
    }

    renderDoc() {
        const { index, total } = this.docPosition();
        const stage = byId('ets-doc-stage');
        const pager = `
            <button data-page-step="-1" ${index <= 0 ? 'disabled' : ''} class="${ICON_BTN} border-transparent dark:border-transparent" aria-label="Trang trước"><i class="fa-solid fa-chevron-left"></i></button>
            <span class="px-1 text-xs font-bold tabular-nums whitespace-nowrap">${this.isTextView ? 'Phần' : 'Trang'} ${index + 1}/${total}</span>
            <button data-page-step="1" ${index >= total - 1 ? 'disabled' : ''} class="${ICON_BTN} border-transparent dark:border-transparent" aria-label="Trang sau"><i class="fa-solid fa-chevron-right"></i></button>
        `;
        byId('ets-pager').innerHTML = `<div class="pointer-events-auto flex items-center rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md overflow-hidden">${pager}</div>`;
        byId('ets-doc-toolbar').innerHTML = `
            <div class="flex items-center">${pager}</div>
            ${segmented('part', this.partOptions(this.section), partOf(this.q))}
            ${this.isTextView ? '<span></span>' : segmented('zoom', ZOOMS, this.zoom)}
        `;
        document.querySelectorAll('[data-page-step]').forEach(btn => btn.addEventListener('click', () => this.stepPage(Number(btn.dataset.pageStep))));
        this.bindDocControls(byId('ets-doc-toolbar'));

        const docKey = `${this.section}-${this.isTextView}-${index}`;
        const isSameDoc = docKey === this.docKey;
        if (isSameDoc && !this.isTextView) return;
        this.docKey = docKey;

        const { scrollTop } = stage;
        stage.innerHTML = this.isTextView ? this.textHtml(index) : this.pageHtml(index);
        stage.scrollTop = isSameDoc ? scrollTop : 0;
        if (!this.isTextView) this.prefetchPages(index);
    }

    textHtml(index) {
        const context = {
            answers: this.attempt.answers,
            correctAnswers: this.correctAnswers,
            isRevealed: (q) => this.isRevealed(q)
        };
        if (this.section === 'lc') {
            const track = this.tests.lc.tracks[index];
            return renderTranscriptText({ track, segment: this.tests.lc.transcript[track.id], ...context });
        }
        const { translation, explanations } = this.tests.rc;
        return renderTranslationText({ group: translation[index], explanations, ...context });
    }

    pageHtml(index) {
        const src = this.tests[this.section].pages[index];
        return `<img src="${src}" alt="Trang ${index + 1} của đề" style="${this.zoomStyle()}" class="block mx-auto h-auto rounded-lg shadow-md bg-white">`;
    }

    zoomStyle() {
        return this.zoom === 100 ? 'width: 100%; max-width: 780px' : `width: ${this.zoom}%; max-width: none`;
    }

    prefetchPages(index) {
        const { pages } = this.tests[this.section];
        [pages[index + 1], pages[index - 1]].filter(Boolean).forEach(src => {
            new Image().src = src;
        });
    }

    /** Resize the page in place and keep the middle of the view where it was. */
    setZoom(zoom) {
        if (this.isTextView) return;
        this.zoom = zoom;
        const stage = byId('ets-doc-stage');
        const middleX = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
        const middleY = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
        stage.querySelector('img').style.cssText = this.zoomStyle();
        stage.scrollLeft = middleX * stage.scrollWidth - stage.clientWidth / 2;
        stage.scrollTop = middleY * stage.scrollHeight - stage.clientHeight / 2;
        this.renderDoc();
    }

    partOptions(section) {
        return this.kind.parts
            .filter(part => sectionOf(PART_RANGES[part][0]) === section)
            .map(part => [part, `P${part}`]);
    }

    bindDocControls(root) {
        root.querySelectorAll('[data-part]').forEach(btn => btn.addEventListener('click', () => {
            closeSheet();
            this.openQuestion(PART_RANGES[btn.dataset.part][0], !this.audio.paused);
        }));
        root.querySelectorAll('[data-zoom]').forEach(btn => btn.addEventListener('click', () => {
            closeSheet();
            this.setZoom(Number(btn.dataset.zoom));
        }));
    }

    openMenu() {
        const isLc = this.section === 'lc';
        const row = (label, control) => `<div class="space-y-1.5"><div class="text-xs font-semibold text-slate-500 dark:text-slate-400">${label}</div>${control}</div>`;
        const body = openSheet(routeTitle(this.route), `
            ${row('Đến Part', segmented('part', this.partOptions(this.section), partOf(this.q), { wide: true }))}
            ${this.isTextView ? '' : row('Cỡ trang', segmented('zoom', ZOOMS, this.zoom, { wide: true }))}
            ${isLc ? `
                ${row('Tốc độ nghe', segmented('speed', SPEEDS, this.playbackRate, { wide: true }))}
                <label class="flex items-center justify-between gap-3 min-h-[2.75rem] text-sm font-medium cursor-pointer">
                    Tự chuyển sang đoạn nghe tiếp theo
                    <input id="ets-auto-advance" type="checkbox" ${this.autoAdvance ? 'checked' : ''} class="w-5 h-5 accent-blue-600">
                </label>
            ` : ''}
            <button id="ets-restart" class="${BTN_SECONDARY} w-full"><i class="fa-solid fa-rotate-right mr-1.5"></i>Làm lại từ đầu</button>
        `);
        this.bindDocControls(body);
        body.querySelectorAll('[data-speed]').forEach(btn => btn.addEventListener('click', () => {
            this.playbackRate = Number(btn.dataset.speed);
            this.audio.playbackRate = this.playbackRate;
            closeSheet();
        }));
        body.querySelector('#ets-auto-advance')?.addEventListener('change', (e) => {
            this.autoAdvance = e.target.checked;
        });
        body.querySelector('#ets-restart').addEventListener('click', () => this.confirmRestart());
    }

    renderDock() {
        const { q } = this;
        const [min, max] = SECTION_RANGES[this.section];
        const state = this.questionState(q);
        const dock = byId('ets-dock');
        dock.innerHTML = `
            <button data-step="-1" ${q <= min ? 'disabled' : ''} class="${ICON_BTN}" aria-label="Câu trước"><i class="fa-solid fa-chevron-left"></i></button>
            <button id="ets-open-omr" class="h-11 px-1 shrink-0 text-xs font-extrabold tabular-nums whitespace-nowrap" aria-haspopup="dialog" aria-label="Câu ${q}, mở phiếu trả lời">Câu ${q} <i class="fa-solid fa-chevron-up ml-0.5 text-blue-600 dark:text-blue-400"></i></button>
            <button data-step="1" ${q >= max ? 'disabled' : ''} class="${ICON_BTN}" aria-label="Câu sau"><i class="fa-solid fa-chevron-right"></i></button>
            <div class="flex-1 min-w-0 flex justify-end gap-1.5">
                ${lettersOf(q).map(letter => `
                    <button data-answer="${letter}" ${this.isDone ? 'disabled' : ''} aria-pressed="${letter === state.chosen}" class="omr-bubble flex-1 max-w-[3rem] h-11 rounded-xl border text-sm font-extrabold ${bubbleClass(letter, state)}">${letter}</button>
                `).join('')}
            </div>
        `;
        dock.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => this.stepQuestion(Number(btn.dataset.step))));
        dock.querySelectorAll('[data-answer]').forEach(btn => btn.addEventListener('click', () => this.selectAnswer(q, btn.dataset.answer, { advance: true })));
        byId('ets-open-omr').addEventListener('click', () => this.openOmr());
    }

    /** On wide screens the answer sheet is a permanent pane, so there is nothing to open. */
    openOmr() {
        const omr = byId('ets-omr');
        if (window.innerWidth >= 768 || omr.open) return;
        omr.showModal();
        byId('ets-omr-list').querySelector(`[data-omr-row="${this.q}"]`)?.scrollIntoView({ block: 'center' });
    }

    closeOmr() {
        byId('ets-omr')?.close();
    }

    matchesFilter(qNum) {
        const { filter } = this;
        if (filter === 'all') return sectionOf(qNum) === this.section;
        if (filter === 'unanswered') return !this.attempt.answers[qNum];
        if (filter === 'wrong') return this.isRevealed(qNum) && this.attempt.answers[qNum] !== this.correctAnswers[qNum];
        return partOf(qNum) === Number(filter.slice(1));
    }

    renderOmr() {
        const { attempt, kind } = this;
        const answered = countAnswers(attempt);
        const filters = [
            ['all', kind.sections.length > 1 ? `Phần ${KINDS[this.section].label}` : 'Tất cả'],
            ...(this.isExamRunning ? [] : [['wrong', 'Câu sai']]),
            ['unanswered', 'Chưa làm'],
            ...this.partOptions(this.section).map(([part, label]) => [`p${part}`, label])
        ];
        const header = byId('ets-omr-header');
        header.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm font-bold">Phiếu trả lời <span class="ml-1 font-semibold text-slate-500 dark:text-slate-400">${answered}/${kind.total}</span></h2>
                <button data-close class="md:hidden w-11 h-11 -my-2 -mr-2 text-slate-500" aria-label="Đóng phiếu trả lời"><i class="fa-solid fa-xmark"></i></button>
            </div>
            ${this.resultHtml(answered)}
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                ${filters.map(([key, label]) => `
                    <button data-filter="${key}" aria-pressed="${key === this.filter}" class="h-11 min-w-[2.75rem] px-3 rounded-xl text-xs font-semibold shrink-0 border ${key === this.filter
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">${label}</button>
                `).join('')}
            </div>
        `;
        header.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
            this.filter = btn.dataset.filter;
            this.renderOmr();
        }));

        const playing = new Set(this.section === 'lc' ? this.tests.lc.tracks[this.trackIdx].questions : []);
        const rows = Object.keys(this.correctAnswers).map(Number)
            .filter(q => this.matchesFilter(q))
            .map(q => this.omrRowHtml(q, playing.has(q)));
        const list = byId('ets-omr-list');
        list.classList.toggle('omr-rows-clickable', this.isTextView);
        list.innerHTML = rows.join('') || '<p class="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Không có câu nào trong bộ lọc này.</p>';
        list.querySelectorAll('[data-omr-letter]').forEach(btn => btn.addEventListener('click', () => {
            this.selectAnswer(Number(btn.closest('[data-omr-row]').dataset.omrRow), btn.dataset.omrLetter);
        }));
        list.querySelectorAll('[data-omr-open]').forEach(btn => btn.addEventListener('click', () => {
            this.openQuestion(Number(btn.dataset.omrOpen), !this.audio.paused);
        }));
        bindOmrRows(list, {
            isTextView: () => this.isTextView,
            onOpen: (q) => this.openQuestion(q, !this.audio.paused)
        });
    }

    omrRowHtml(q, isPlaying) {
        const state = this.questionState(q);
        let badge = '';
        if (state.revealed) {
            badge = state.chosen === state.correct
                ? '<i class="fa-solid fa-circle-check text-emerald-500" aria-label="Đúng"></i>'
                : `<span class="text-xs font-bold text-rose-600 dark:text-rose-400">ĐA ${state.correct}</span>`;
        }
        return `
            <div data-omr-row="${q}" class="flex items-center justify-between gap-2 px-1 py-1 rounded-xl border ${isPlaying
                ? 'border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-100 dark:border-slate-800/80'}">
                <button data-omr-open="${q}" class="w-11 h-11 text-xs font-extrabold hover:text-blue-600 shrink-0" aria-label="Mở câu ${q}">${q}</button>
                <div data-omr-bubbles class="flex items-center gap-1.5">
                    ${lettersOf(q).map(letter => `<button data-omr-letter="${letter}" aria-label="Câu ${q}, đáp án ${letter}" aria-pressed="${letter === state.chosen}" class="omr-bubble w-11 h-11 md:w-9 md:h-9 rounded-full border text-xs font-bold ${bubbleClass(letter, state)}">${letter}</button>`).join('')}
                </div>
                <div class="w-11 text-right shrink-0 pr-1">${badge}</div>
            </div>
        `;
    }

    resultHtml(answered) {
        if (this.isExamRunning || answered === 0 && !this.isDone) return '';
        const { parts, sections, correct, scaled, score } = gradeAttempt(this.route.kind, this.attempt.answers, this.correctAnswers);
        const box = (html) => `<div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 space-y-1">${html}</div>`;
        if (!this.isDone) return box(`<div class="text-sm font-bold">Đúng ${correct}/${answered} câu đã làm</div>`);

        const headline = this.route.kind === 'full'
            ? `Ước lượng ${score}/990 điểm, đúng ${correct}/200`
            : `Đúng ${correct}/100 câu`;
        return box(`
            <div class="text-sm font-bold">${headline}</div>
            ${this.route.kind === 'full' ? `<div class="text-xs font-semibold">Nghe ${scaled.lc}/495 (${sections.lc}/100), Đọc ${scaled.rc}/495 (${sections.rc}/100)</div>` : ''}
            <div class="text-xs flex flex-wrap gap-x-3">${Object.entries(parts).map(([part, { right, total }]) => `<span>P${part} ${right}/${total}</span>`).join('')}</div>
            <div class="text-xs">Cao nhất: ${this.attempt[this.kind.bestKey]}/${this.kind.maxScore}</div>
        `);
    }
}
