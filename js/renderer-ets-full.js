import {
    isMobileViewport,
    releaseWakeLock,
    renderZoomButtons,
    bindDocStageGestures,
    renderCompactAudioDeck,
    syncAudioDeckProgress,
    bindCompactAudioDeck,
    renderQuickFillMarkup,
    bindQuickFillEvents,
    bindOmrRows
} from './ets-shared.js?v=20261227c';
import {
    loadLcTest,
    estimateTranscriptPage,
    renderTranscriptPartPills,
    renderTranscriptText
} from './lc-transcript.js?v=20261227c';
import {
    loadRcTest,
    findGroupIndex,
    rcPageForQuestion,
    renderTranslationText
} from './rc-translation.js?v=20261227c';
import { renderLockableTabButton, scrollToQuestion } from './parallel-text.js?v=20261227c';

const LETTERS_4 = ['A', 'B', 'C', 'D'];
const LETTERS_3 = ['A', 'B', 'C'];
const FULL_TEST_SECONDS = 120 * 60;

/**
 * Reference TOEIC L&R section score estimator (5-495, step 5).
 */
function estimateSectionScore(rawCorrect) {
    if (rawCorrect <= 6) return 5;
    if (rawCorrect >= 95) return 495;
    const raw = 5 + ((rawCorrect - 6) * 490) / 89;
    return Math.min(495, Math.max(5, Math.round(raw / 5) * 5));
}

export class EtsFullController {
    constructor({ store, saveStore, onOpenConfirm, onProgressChange }) {
        this.store = store;
        this.saveStore = saveStore;
        this.onOpenConfirm = onOpenConfirm;
        this.onProgressChange = onProgressChange;

        this.lcTests = [];
        this.rcTests = [];
        this.loadedPairs = new Map();
        this.activeTestNum = 1;

        this.section = 'lc'; // 'lc' | 'rc'
        this.lcDocTab = 'question'; // 'question' | 'transcript'
        this.rcDocTab = 'question'; // 'question' | 'translation'
        this.lcPage = 1;
        this.lcTranscriptPage = 1;
        this.rcPage = 1;
        this.zoomPercent = 100;
        this.omrFilter = 'section'; // 'section' | 'all' | 'unanswered' | 'wrong'
        this.mobileTab = 'doc'; // 'doc' | 'omr'
        this.quickQ = 1;
        this.quickFillCollapsed = false;

        this.currentTrackIdx = 0;
        this.autoAdvance = true;
        this.playbackRate = 1.0;

        this.timerInterval = null;
        this.secondsLeft = FULL_TEST_SECONDS;
    }

    setManifest({ lcTests, rcTests }) {
        this.lcTests = lcTests || [];
        this.rcTests = rcTests || [];
    }

    getTestKey(testNum = this.activeTestNum) {
        return `ets-2026-full-${String(testNum).padStart(2, '0')}`;
    }

    getProgress(testNum = this.activeTestNum) {
        const key = this.getTestKey(testNum);
        if (!this.store.etsFull[key]) {
            this.store.etsFull[key] = {
                answers: {},
                submitted: false,
                elapsedSeconds: 0,
                bestTotalScore: null
            };
        }
        return this.store.etsFull[key];
    }

    isTranscriptView() {
        return this.section === 'lc' && this.lcDocTab === 'transcript' && this.getProgress().submitted;
    }

    /** Whether the Reading section opens on the translation; it needs a submitted, translated test. */
    usesTranslation() {
        const pair = this.loadedPairs.get(this.activeTestNum);
        return this.rcDocTab === 'translation' && this.getProgress().submitted && Boolean(pair?.rc.translation);
    }

    /** Page shown in the doc pane: one per track in the EN/VI transcript, one per group in the translation. */
    getCurrentPage() {
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (this.section === 'rc') {
            return this.usesTranslation() ? findGroupIndex(pair.rc.translation, this.rcPage) + 1 : this.rcPage;
        }
        if (!this.isTranscriptView()) return this.lcPage;
        return pair?.lc.transcript ? this.currentTrackIdx + 1 : this.lcTranscriptPage;
    }

    async loadTest(testNum = this.activeTestNum) {
        this.stopAllAudioAndTimers();
        this.activeTestNum = Number(testNum) || 1;

        if (!this.loadedPairs.has(this.activeTestNum)) {
            const lcMeta = this.lcTests.find(t => t.testNumber === this.activeTestNum);
            const rcMeta = this.rcTests.find(t => t.testNumber === this.activeTestNum);
            if (!lcMeta || !rcMeta) throw new Error(`Không tìm thấy Full Test ${this.activeTestNum}`);
            const [lc, rc] = await Promise.all([loadLcTest(lcMeta), loadRcTest(rcMeta)]);
            this.loadedPairs.set(this.activeTestNum, { lc, rc });
        }

        const prog = this.getProgress();
        this.section = 'lc';
        this.lcDocTab = 'question';
        this.rcDocTab = 'question';
        this.lcPage = 1;
        this.lcTranscriptPage = 1;
        this.rcPage = 1;
        this.currentTrackIdx = 0;
        this.quickQ = 1;
        this.omrFilter = 'section';

        if (!prog.submitted) {
            this.secondsLeft = Math.max(60, FULL_TEST_SECONDS - (prog.elapsedSeconds || 0));
            this.startTimer();
        }
        this.render();
    }

    stopAllAudioAndTimers() {
        this.stopTimer();
        releaseWakeLock();
        const audio = document.getElementById('ets-full-audio');
        if (audio && !audio.paused) audio.pause();
    }

    startTimer() {
        this.stopTimer();
        this.timerInterval = setInterval(() => {
            const prog = this.getProgress();
            if (prog.submitted) {
                this.stopTimer();
                return;
            }
            this.secondsLeft = Math.max(0, this.secondsLeft - 1);
            prog.elapsedSeconds = FULL_TEST_SECONDS - this.secondsLeft;
            this.updateTimerBadge();
            if (this.secondsLeft % 10 === 0) this.saveStore(this.store);
            if (this.secondsLeft <= 0) {
                this.stopTimer();
                this.submitTest();
            }
        }, 1000);
    }

    stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    updateTimerBadge() {
        const mins = Math.floor(this.secondsLeft / 60);
        const secs = this.secondsLeft % 60;
        const text = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        const el = document.getElementById('ets-full-timer');
        const elMob = document.getElementById('ets-full-timer-mob');
        if (el) el.textContent = text;
        if (elMob) elMob.textContent = text;
    }

    setSection(sec) {
        if (this.section === sec) return;
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (sec !== 'lc') {
            releaseWakeLock();
            const audio = document.getElementById('ets-full-audio');
            if (audio && !audio.paused) audio.pause();
            if (this.quickQ <= 100) this.quickQ = 101;
        } else if (this.quickQ > 100) {
            this.quickQ = pair?.lc?.tracks?.[this.currentTrackIdx]?.questions?.[0] || 1;
        }
        this.section = sec;
        this.omrFilter = 'section';
        this.render();
    }

    setPage(pageNum) {
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (!pair) return;
        if (this.section === 'lc') {
            if (this.isTranscriptView()) {
                if (pair.lc.transcript) {
                    this.selectTrack(pageNum - 1, this.isAudioPlaying());
                    return;
                }
                this.lcTranscriptPage = Math.max(1, Math.min(pair.lc.transcriptPages.length, pageNum));
            } else {
                this.lcPage = Math.max(1, Math.min(pair.lc.pages.length, pageNum));
            }
        } else if (this.usesTranslation()) {
            const groups = pair.rc.translation;
            this.rcPage = groups[Math.max(1, Math.min(groups.length, pageNum)) - 1].page;
        } else {
            this.rcPage = Math.max(1, Math.min(pair.rc.pages.length, pageNum));
        }
        this.renderPageImageOnly();
    }

    syncDocToTrack(lcTest, idx) {
        const track = lcTest.tracks[idx];
        this.currentTrackIdx = idx;
        this.lcPage = track.page;
        this.lcTranscriptPage = estimateTranscriptPage(track, lcTest.transcriptPages.length);
    }

    selectTrack(idx, autoPlay = false) {
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (!pair || idx < 0 || idx >= pair.lc.tracks.length) return;
        const track = pair.lc.tracks[idx];
        if (track.questions?.length && !track.questions.includes(this.quickQ)) {
            this.quickQ = track.questions[0];
        }
        this.syncDocToTrack(pair.lc, idx);
        if (this.section !== 'lc') {
            this.section = 'lc';
            this.render();
            const audio = document.getElementById('ets-full-audio');
            if (autoPlay && audio) audio.play().catch(() => {});
            return;
        }
        this.updateAudioBar(pair.lc, autoPlay);
        this.renderPageImageOnly();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
    }

    updateAudioBar(lcTest, autoPlay = false) {
        const track = lcTest.tracks[this.currentTrackIdx];
        const audio = document.getElementById('ets-full-audio');
        const label = document.getElementById('ets-full-track-label');
        const prevBtn = document.getElementById('ets-full-track-prev');
        const nextBtn = document.getElementById('ets-full-track-next');
        if (!track || !audio) return;

        if (label) {
            label.textContent = `T${this.currentTrackIdx + 1}/${lcTest.tracks.length} • ${track.label} (P${track.part})`;
        }
        if (prevBtn) prevBtn.disabled = this.currentTrackIdx === 0;
        if (nextBtn) nextBtn.disabled = this.currentTrackIdx === lcTest.tracks.length - 1;

        if (audio.getAttribute('src') !== track.audio) {
            audio.src = track.audio;
            audio.playbackRate = this.playbackRate;
            syncAudioDeckProgress('ets-full', audio);
        }
        if (autoPlay) audio.play().catch(() => {});
    }

    isAudioPlaying() {
        const audio = document.getElementById('ets-full-audio');
        return Boolean(audio && !audio.paused);
    }

    /** Whether the doc pane shows the transcript or the translation instead of the printed test. */
    isTextView() {
        return this.section === 'lc' ? this.isTranscriptView() : this.usesTranslation();
    }

    /** Open a question in its section; on mobile this also switches to the doc tab. */
    openQuestion(qNum, autoPlay) {
        const pair = this.loadedPairs.get(this.activeTestNum);
        const isMobileOmr = isMobileViewport() && this.mobileTab !== 'doc';
        this.quickQ = qNum;

        if (qNum <= 100) {
            const trackIdx = pair.lc.tracks.findIndex(t => t.questions.includes(qNum));
            if (isMobileOmr) {
                this.section = 'lc';
                this.mobileTab = 'doc';
                this.syncDocToTrack(pair.lc, trackIdx);
                this.render();
                this.updateAudioBar(pair.lc, autoPlay);
            } else {
                this.selectTrack(trackIdx, autoPlay);
            }
        } else {
            this.rcPage = rcPageForQuestion(pair.rc, qNum, this.usesTranslation());
            if (this.section !== 'rc' || isMobileOmr) {
                if (this.isAudioPlaying()) document.getElementById('ets-full-audio').pause();
                this.section = 'rc';
                this.omrFilter = 'section';
                if (isMobileOmr) this.mobileTab = 'doc';
                this.render();
            } else {
                this.renderPageImageOnly();
                this.renderQuickFillOnly();
            }
        }
        if (this.isTextView()) scrollToQuestion('ets-full-doc-stage', qNum, qNum <= 100 ? 'nearest' : 'center');
    }

    selectAnswer(qNum, letter) {
        const prog = this.getProgress();
        if (prog.submitted) {
            if (this.isTextView()) this.openQuestion(qNum, this.isAudioPlaying());
            return;
        }
        prog.answers[String(qNum)] = letter;
        this.saveStore(this.store);
        this.onProgressChange?.();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
    }

    submitTest() {
        this.stopAllAudioAndTimers();
        const pair = this.loadedPairs.get(this.activeTestNum);
        const prog = this.getProgress();
        if (!pair) return;

        prog.submitted = true;
        const stats = this.computeStats(pair, prog);
        if (prog.bestTotalScore === null || stats.totalScaled > prog.bestTotalScore) {
            prog.bestTotalScore = stats.totalScaled;
        }
        this.saveStore(this.store);
        this.onProgressChange?.();
        this.render();
    }

    resetCurrentTest() {
        const prog = this.getProgress();
        prog.answers = {};
        prog.submitted = false;
        prog.elapsedSeconds = 0;
        this.lcDocTab = 'question';
        this.rcDocTab = 'question';
        this.lcPage = 1;
        this.lcTranscriptPage = 1;
        this.rcPage = 1;
        this.currentTrackIdx = 0;
        this.quickQ = this.section === 'lc' ? 1 : 101;
        this.secondsLeft = FULL_TEST_SECONDS;
        this.omrFilter = 'section';
        this.saveStore(this.store);
        this.onProgressChange?.();
        this.startTimer();
        this.render();
    }

    computeStats(pair, prog) {
        const partRanges = {
            1: [1, 6], 2: [7, 31], 3: [32, 70], 4: [71, 100],
            5: [101, 130], 6: [131, 146], 7: [147, 200]
        };
        const parts = {
            1: { right: 0, total: 6 }, 2: { right: 0, total: 25 },
            3: { right: 0, total: 39 }, 4: { right: 0, total: 30 },
            5: { right: 0, total: 30 }, 6: { right: 0, total: 16 },
            7: { right: 0, total: 54 }
        };
        let lcCorrect = 0;
        let rcCorrect = 0;
        let answeredCount = 0;

        for (let q = 1; q <= 200; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            if (chosen) answeredCount++;
            const ansKey = q <= 100 ? pair.lc.answers[key] : pair.rc.answers[key];
            if (chosen && chosen === ansKey) {
                if (q <= 100) lcCorrect++;
                else rcCorrect++;
                for (const [p, [min, max]] of Object.entries(partRanges)) {
                    if (q >= min && q <= max) parts[p].right++;
                }
            }
        }

        const lcScaled = estimateSectionScore(lcCorrect);
        const rcScaled = estimateSectionScore(rcCorrect);
        return {
            lcCorrect,
            rcCorrect,
            totalCorrect: lcCorrect + rcCorrect,
            answeredCount,
            lcScaled,
            rcScaled,
            totalScaled: lcScaled + rcScaled,
            parts
        };
    }

    render() {
        const container = document.getElementById('ets-full-container');
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (!container || !pair) return;

        const prog = this.getProgress();
        const stats = this.computeStats(pair, prog);
        const activeTrack = pair.lc.tracks[this.currentTrackIdx] || pair.lc.tracks[0];

        const testOptions = Array.from({ length: 10 }, (_, idx) => {
            const num = idx + 1;
            const p = this.store.etsFull[this.getTestKey(num)];
            const badge = p?.bestTotalScore ? ` (${p.bestTotalScore}/990)` : '';
            return `<option value="${num}" ${num === this.activeTestNum ? 'selected' : ''}>ETS 2026 Full Test ${String(num).padStart(2, '0')} (200 câu)${badge}</option>`;
        }).join('');

        container.innerHTML = `
            <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3.5 shadow-2xs space-y-2">
                <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                        <select id="ets-full-test-select" aria-label="Chọn Full Test ETS 2026" class="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                            ${testOptions}
                        </select>

                        <div class="flex flex-wrap items-center justify-between w-full sm:w-auto gap-2">
                            <div class="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                                <button id="ets-full-sec-lc" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${this.section === 'lc' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    <span class="sm:hidden">Nghe</span>
                                    <span class="hidden sm:inline">Nghe (1–100)</span>
                                </button>
                                <button id="ets-full-sec-rc" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${this.section === 'rc' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    <span class="sm:hidden">Đọc</span>
                                    <span class="hidden sm:inline">Đọc (101–200)</span>
                                </button>
                            </div>

                            <div class="flex md:hidden items-center gap-1.5 shrink-0">
                                <span id="ets-full-timer-mob" class="font-mono font-bold text-xs text-amber-600 dark:text-amber-400 px-2 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                                    120:00
                                </span>
                                ${!prog.submitted ? `
                                    <button id="ets-full-btn-submit-mob" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">
                                        Nộp (${stats.answeredCount})
                                    </button>
                                ` : `
                                    <button id="ets-full-btn-reset-mob" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                        <i class="fa-solid fa-rotate-right"></i>
                                    </button>
                                `}
                            </div>
                        </div>
                    </div>

                    <div class="hidden md:flex items-center justify-end gap-2 shrink-0">
                        <span id="ets-full-timer" class="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                            120:00
                        </span>
                        ${!prog.submitted ? `
                            <button id="ets-full-btn-submit" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors">
                                Nộp bài (${stats.answeredCount}/200)
                            </button>
                        ` : `
                            <button id="ets-full-btn-reset" class="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors">
                                <i class="fa-solid fa-rotate-right mr-1"></i> Làm lại đề
                            </button>
                        `}
                    </div>
                </div>

                ${this.section === 'lc' ? renderCompactAudioDeck({
                    idPrefix: 'ets-full',
                    trackIdx: this.currentTrackIdx,
                    totalTracks: pair.lc.tracks.length,
                    track: activeTrack,
                    autoAdvance: this.autoAdvance,
                    playbackRate: this.playbackRate
                }) : ''}
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-4 items-start">
                <section class="${this.mobileTab === 'doc' ? 'flex' : 'hidden'} md:flex md:col-span-7 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs ${this.section === 'lc' ? 'md:h-[calc(100vh-13rem)]' : 'md:h-[calc(100vh-10.5rem)]'}">
                    <div id="ets-full-doc-toolbar" class="p-2 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-2 shrink-0"></div>
                    <div id="ets-full-doc-stage" class="ets-page-stage flex-1 overflow-auto bg-slate-200/70 dark:bg-slate-950 p-1.5 sm:p-4 flex justify-center items-start"></div>
                </section>

                <section class="${this.mobileTab === 'omr' ? 'flex' : 'hidden'} md:flex md:col-span-5 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs ${this.section === 'lc' ? 'md:h-[calc(100vh-13rem)]' : 'md:h-[calc(100vh-10.5rem)]'}">
                    <div id="ets-full-omr-header" class="p-2.5 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 space-y-2 shrink-0"></div>
                    <div id="ets-full-omr-list" class="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2"></div>
                </section>
            </div>

            <nav class="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg">
                ${this.mobileTab === 'doc' ? '<div id="ets-full-qf-bar"></div>' : ''}
                <div class="px-3 pt-1.5 pb-safe flex items-center gap-2">
                    ${this.section === 'lc' ? `
                        <button id="ets-full-mob-play" class="h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0">
                            <i class="fa-solid fa-play"></i> <span>Phát</span>
                        </button>
                    ` : ''}
                    <button id="ets-full-mob-doc" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 ${this.mobileTab === 'doc' ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-regular fa-file-image"></i> <span>${this.isTranscriptView() ? 'Script' : 'Đề'} (${this.getCurrentPage()})</span>
                    </button>
                    <button id="ets-full-mob-omr" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 ${this.mobileTab === 'omr' ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/200)</span>
                    </button>
                </div>
            </nav>
        `;

        this.bindEvents(pair, prog, stats);
        this.updateTimerBadge();
        if (this.section === 'lc') this.updateAudioBar(pair.lc, false);
        this.renderPageImageOnly();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
    }

    bindEvents(pair, prog, stats) {
        document.getElementById('ets-full-test-select')?.addEventListener('change', (e) => {
            this.loadTest(parseInt(e.target.value, 10));
        });
        document.getElementById('ets-full-sec-lc')?.addEventListener('click', () => this.setSection('lc'));
        document.getElementById('ets-full-sec-rc')?.addEventListener('click', () => this.setSection('rc'));

        const submitHandler = () => {
            this.onOpenConfirm(
                'Nộp bài Full Test 200 câu?',
                `Bạn đã tô ${stats.answeredCount}/200 câu. Hệ thống sẽ chấm điểm và quy đổi thang TOEIC tham khảo (10–990).`,
                () => this.submitTest()
            );
        };
        const resetHandler = () => {
            this.onOpenConfirm(
                'Làm lại Full Test này?',
                'Toàn bộ đáp án đã tô cho Full Test này sẽ được xóa về 0 (điểm cao nhất vẫn được giữ lại).',
                () => this.resetCurrentTest()
            );
        };
        document.getElementById('ets-full-btn-submit')?.addEventListener('click', submitHandler);
        document.getElementById('ets-full-btn-submit-mob')?.addEventListener('click', submitHandler);
        document.getElementById('ets-full-btn-reset')?.addEventListener('click', resetHandler);
        document.getElementById('ets-full-btn-reset-mob')?.addEventListener('click', resetHandler);

        const togglePlay = () => {
            const audio = document.getElementById('ets-full-audio');
            if (!audio) return;
            if (audio.paused) {
                const track = pair.lc.tracks[this.currentTrackIdx];
                if (track && !this.isTranscriptView() && this.lcPage !== track.page) this.setPage(track.page);
                audio.play().catch(() => {});
            } else {
                audio.pause();
            }
        };

        if (this.section === 'lc') {
            bindCompactAudioDeck({
                idPrefix: 'ets-full',
                controller: this,
                totalTracks: pair.lc.tracks.length,
                togglePlay
            });
            document.getElementById('ets-full-mob-play')?.addEventListener('click', togglePlay);
        }

        document.getElementById('ets-full-mob-doc')?.addEventListener('click', () => {
            this.mobileTab = 'doc';
            this.render();
        });
        document.getElementById('ets-full-mob-omr')?.addEventListener('click', () => {
            this.mobileTab = 'omr';
            this.render();
        });
    }

    renderQuickFillOnly() {
        const bar = document.getElementById('ets-full-qf-bar');
        const pair = this.loadedPairs.get(this.activeTestNum);
        if (!bar || !pair || this.mobileTab !== 'doc') return;

        const prog = this.getProgress();
        const isLc = this.section === 'lc';
        const minQ = isLc ? 1 : 101;
        const maxQ = isLc ? 100 : 200;
        const q = Math.max(minQ, Math.min(maxQ, this.quickQ));
        this.quickQ = q;

        const key = String(q);
        const chosen = prog.answers[key];
        const correct = q <= 100 ? pair.lc.answers[key] : pair.rc.answers[key];

        bar.innerHTML = renderQuickFillMarkup({
            idPrefix: 'ets-full',
            qNum: q,
            minQ,
            maxQ,
            chosen,
            correct,
            reveal: prog.submitted,
            locked: prog.submitted,
            lastFeedback: null,
            collapsed: this.quickFillCollapsed
        });

        bindQuickFillEvents({
            idPrefix: 'ets-full',
            minQ,
            maxQ,
            controller: this,
            onStep: (delta) => {
                this.quickQ = Math.max(minQ, Math.min(maxQ, this.quickQ + delta));
                if (this.isTextView()) this.openQuestion(this.quickQ, this.isAudioPlaying());
                else this.renderQuickFillOnly();
            },
            onSelect: (letter) => {
                if (prog.submitted) return;
                this.quickQ = Math.min(maxQ, q + 1);
                this.selectAnswer(q, letter);
            }
        });
    }

    renderPageImageOnly() {
        const pair = this.loadedPairs.get(this.activeTestNum);
        const toolbar = document.getElementById('ets-full-doc-toolbar');
        const stage = document.getElementById('ets-full-doc-stage');
        if (!pair || !toolbar || !stage) return;

        const isLc = this.section === 'lc';
        const isTr = this.isTranscriptView();
        const isText = isTr && Boolean(pair.lc.transcript);
        const isTranslation = !isLc && this.usesTranslation();
        const lcList = isText ? pair.lc.tracks : (isTr ? pair.lc.transcriptPages : pair.lc.pages);
        const list = isLc ? lcList : (isTranslation ? pair.rc.translation : pair.rc.pages);
        const curPage = this.getCurrentPage();
        const pageLabel = isTranslation ? 'Dịch' : (isTr ? 'Script' : null);
        document.getElementById('ets-full-omr-list')?.classList.toggle('omr-rows-clickable', this.isTextView());

        const mobDoc = document.getElementById('ets-full-mob-doc');
        if (mobDoc) {
            mobDoc.innerHTML = `<i class="fa-regular fa-file-image"></i> <span>${pageLabel ?? 'Đề'} (${curPage}/${list.length})</span>`;
        }

        const partPills = isText
            ? renderTranscriptPartPills(pair.lc.tracks, this.currentTrackIdx, 'data-fj')
            : isLc
            ? (isTr
                ? `<button data-fj="1" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage <= 2 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P1</button>
                   <button data-fj="3" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 3 && curPage <= 7 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P2</button>
                   <button data-fj="8" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 8 && curPage <= 19 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P3</button>
                   <button data-fj="20" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 20 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P4</button>`
                : `<button data-fj="2" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage <= 4 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P1</button>
                   <button data-fj="5" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage === 5 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P2</button>
                   <button data-fj="6" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 6 && curPage <= 9 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P3</button>
                   <button data-fj="10" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 10 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P4</button>`)
            : `<button data-fj="1" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage <= 3 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P5</button>
               <button data-fj="4" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 4 && curPage <= 7 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P6</button>
               <button data-fj="8" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 8 ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}">P7</button>`;

        toolbar.innerHTML = `
            <div class="flex items-center gap-1">
                <button id="ets-full-prev-page" ${curPage <= 1 ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <span class="px-2 text-xs font-bold text-slate-700 dark:text-slate-200">${pageLabel ?? 'Trang'} ${curPage}/${list.length}</span>
                <button id="ets-full-next-page" ${curPage >= list.length ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </div>
            ${isLc ? `
                <div class="flex items-center gap-1">
                    <button id="ets-full-doc-q" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${!isTr ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">Đề thi</button>
                    ${renderLockableTabButton({ id: 'ets-full-doc-tr', label: 'Transcript', active: isTr, locked: !this.getProgress().submitted })}
                </div>
            ` : ''}
            ${!isLc && pair.rc.translation ? `
                <div class="flex items-center gap-1">
                    <button id="ets-full-rc-doc-q" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${!isTranslation ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">Đề thi</button>
                    ${renderLockableTabButton({ id: 'ets-full-rc-doc-vi', label: pair.rc.explanations ? 'Dịch & giải thích' : 'Bản dịch', active: isTranslation, locked: !this.getProgress().submitted })}
                </div>
            ` : ''}
            <div class="flex items-center gap-1">${partPills}</div>
            <div class="flex items-center gap-1">
                ${isText || isTranslation ? '' : renderZoomButtons(this.zoomPercent, 'data-fz')}
            </div>
        `;

        if (isText) {
            const track = pair.lc.tracks[this.currentTrackIdx];
            stage.innerHTML = renderTranscriptText({
                track,
                segment: pair.lc.transcript[track.id],
                answers: this.getProgress().answers,
                correctAnswers: pair.lc.answers,
                isRevealed: () => true
            });
        } else if (isTranslation) {
            stage.innerHTML = renderTranslationText({
                group: list[curPage - 1],
                explanations: pair.rc.explanations,
                answers: this.getProgress().answers,
                correctAnswers: pair.rc.answers,
                isRevealed: () => true
            });
        } else {
            const widthCls = this.zoomPercent === 100 ? 'w-full max-w-[780px]' : 'max-w-none';
            const inlineStyle = this.zoomPercent === 100 ? '' : `style="width: ${this.zoomPercent}%"`;
            stage.innerHTML = `<img src="${list[curPage - 1]}" alt="Full Test ${this.activeTestNum} ${isTr ? 'transcript' : 'trang'} ${curPage}" class="${widthCls} h-auto rounded-lg shadow-md bg-white" ${inlineStyle}>`;
        }
        stage.scrollTop = 0;

        const isTextView = () => (this.section === 'rc'
            ? this.usesTranslation()
            : this.isTranscriptView() && Boolean(this.loadedPairs.get(this.activeTestNum).lc.transcript));
        bindDocStageGestures({
            stageEl: stage,
            getZoom: () => (isTextView() ? 100 : this.zoomPercent),
            onSetZoom: (z) => {
                if (isTextView()) return;
                this.zoomPercent = z;
                this.renderPageImageOnly();
            },
            onStepPage: (delta) => this.setPage(this.getCurrentPage() + delta)
        });

        document.getElementById('ets-full-prev-page')?.addEventListener('click', () => this.setPage(curPage - 1));
        document.getElementById('ets-full-next-page')?.addEventListener('click', () => this.setPage(curPage + 1));
        document.getElementById('ets-full-doc-q')?.addEventListener('click', () => {
            this.lcDocTab = 'question';
            this.renderPageImageOnly();
        });
        document.getElementById('ets-full-doc-tr')?.addEventListener('click', () => {
            this.lcDocTab = 'transcript';
            this.renderPageImageOnly();
        });
        document.getElementById('ets-full-rc-doc-q')?.addEventListener('click', () => {
            this.rcDocTab = 'question';
            this.renderPageImageOnly();
        });
        document.getElementById('ets-full-rc-doc-vi')?.addEventListener('click', () => {
            this.rcDocTab = 'translation';
            this.renderPageImageOnly();
        });
        toolbar.querySelectorAll('[data-fj]').forEach(b => b.addEventListener('click', () => {
            const p = parseInt(b.dataset.fj, 10);
            if (!isLc) {
                if (p === 1 && this.quickQ > 130) this.quickQ = 101;
                else if (p === 4 && (this.quickQ < 131 || this.quickQ > 146)) this.quickQ = 131;
                else if (p === 8 && this.quickQ < 147) this.quickQ = 147;
                this.renderQuickFillOnly();
            }
            this.setPage(p);
        }));
        toolbar.querySelectorAll('[data-fz]').forEach(b => b.addEventListener('click', () => {
            this.zoomPercent = parseInt(b.dataset.fz, 10);
            this.renderPageImageOnly();
        }));
    }

    renderOmrOnly() {
        const pair = this.loadedPairs.get(this.activeTestNum);
        const headerEl = document.getElementById('ets-full-omr-header');
        const listEl = document.getElementById('ets-full-omr-list');
        if (!pair || !headerEl || !listEl) return;

        const prog = this.getProgress();
        const stats = this.computeStats(pair, prog);
        const activeTrack = pair.lc.tracks[this.currentTrackIdx];
        const activeQuestions = new Set(this.section === 'lc' ? (activeTrack?.questions || []) : []);

        const mobOmr = document.getElementById('ets-full-mob-omr');
        if (mobOmr) mobOmr.innerHTML = `<i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/200)</span>`;
        const subBtn = document.getElementById('ets-full-btn-submit');
        if (subBtn) subBtn.textContent = `Nộp bài (${stats.answeredCount}/200)`;
        const subMob = document.getElementById('ets-full-btn-submit-mob');
        if (subMob) subMob.textContent = `Nộp (${stats.answeredCount})`;

        const scoreBanner = prog.submitted ? `
            <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">Ước lượng: ${stats.totalScaled}/990 điểm</span>
                    <span class="text-xs font-bold text-emerald-700 dark:text-emerald-400">Đúng ${stats.totalCorrect}/200</span>
                </div>
                <div class="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    LC: <strong>${stats.lcScaled}/495</strong> (${stats.lcCorrect}/100) • RC: <strong>${stats.rcScaled}/495</strong> (${stats.rcCorrect}/100)
                </div>
                <div class="text-[10px] text-slate-500 dark:text-slate-400">
                    P1: ${stats.parts[1].right}/6 • P2: ${stats.parts[2].right}/25 • P3: ${stats.parts[3].right}/39 • P4: ${stats.parts[4].right}/30 • P5: ${stats.parts[5].right}/30 • P6: ${stats.parts[6].right}/16 • P7: ${stats.parts[7].right}/54
                </div>
            </div>
        ` : '';

        const filters = [
            ['section', this.section === 'lc' ? 'Phần Nghe (1–100)' : 'Phần Đọc (101–200)'],
            ['all', 'Cả 200 câu'],
            ['unanswered', 'Chưa tô'],
            ...(prog.submitted ? [['wrong', 'Câu sai']] : [])
        ];

        headerEl.innerHTML = `
            ${scoreBanner}
            <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-slate-800 dark:text-white">OMR 1–200</span>
                <span class="font-semibold text-blue-600 dark:text-blue-400">${stats.answeredCount}/200</span>
            </div>
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                ${filters.map(([key, label]) => `
                    <button data-full-filter="${key}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${this.omrFilter === key ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">
                        ${label}
                    </button>
                `).join('')}
            </div>
        `;

        headerEl.querySelectorAll('[data-full-filter]').forEach(b => {
            b.addEventListener('click', () => {
                this.omrFilter = b.dataset.fullFilter;
                this.renderOmrOnly();
            });
        });

        const startQ = (this.omrFilter === 'section' && this.section === 'rc') ? 101 : 1;
        const endQ = (this.omrFilter === 'section' && this.section === 'lc') ? 100 : 200;

        const rows = [];
        for (let q = startQ; q <= endQ; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            const correct = q <= 100 ? pair.lc.answers[key] : pair.rc.answers[key];
            if (this.omrFilter === 'unanswered' && chosen) continue;
            if (this.omrFilter === 'wrong' && (!prog.submitted || chosen === correct)) continue;

            const letters = (q >= 7 && q <= 31) ? LETTERS_3 : LETTERS_4;
            const bubbles = letters.map(letter => {
                const isSelected = chosen === letter;
                const isRightAns = correct === letter;
                let cls = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400';
                if (prog.submitted) {
                    if (isRightAns) cls = 'border-emerald-600 bg-emerald-600 text-white';
                    else if (isSelected) cls = 'border-rose-600 bg-rose-600 text-white';
                    else cls = 'border-slate-200/70 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400';
                } else if (isSelected) {
                    cls = 'border-blue-600 bg-blue-600 text-white';
                }
                return `<button data-fq="${q}" data-fl="${letter}" class="omr-bubble w-8 h-8 lg:w-9 lg:h-9 rounded-full border text-xs font-bold flex items-center justify-center ${cls}">${letter}</button>`;
            }).join('');

            const isCurrentTrackQ = activeQuestions.has(q);
            const rowRing = isCurrentTrackQ
                ? 'border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-850/70';

            const statusBadge = prog.submitted
                ? (chosen === correct
                    ? '<i class="fa-solid fa-circle-check text-emerald-500 text-sm"></i>'
                    : `<span class="text-[11px] font-bold text-rose-600 dark:text-rose-400">ĐA: ${correct}</span>`)
                : (isCurrentTrackQ ? '<i class="fa-solid fa-volume-high text-blue-500 text-xs"></i>' : '');

            rows.push(`
                <div data-omr-row="${q}" class="flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-2 rounded-xl border ${rowRing}">
                    <button data-fq-jump="${q}" class="w-9 sm:w-10 text-left text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:text-blue-600 shrink-0">${q}</button>
                    <div data-omr-bubbles class="flex items-center gap-1.5 sm:gap-2">${bubbles}</div>
                    <div class="w-11 sm:w-12 text-right shrink-0">${statusBadge}</div>
                </div>
            `);
        }

        listEl.innerHTML = rows.length > 0
            ? rows.join('')
            : '<div class="py-10 text-center text-xs text-slate-400">Không có câu nào khớp bộ lọc hiện tại.</div>';

        listEl.querySelectorAll('[data-fq]').forEach(b => b.addEventListener('click', () => this.selectAnswer(Number(b.dataset.fq), b.dataset.fl)));
        listEl.querySelectorAll('[data-fq-jump]').forEach(b => b.addEventListener('click', () => this.openQuestion(Number(b.dataset.fqJump), true)));
        bindOmrRows(listEl, {
            isTextView: () => this.isTextView(),
            onOpen: (qNum) => this.openQuestion(qNum, this.isAudioPlaying())
        });
    }
}
