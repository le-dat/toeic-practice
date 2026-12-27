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
import { renderLockableTabButton, scrollToQuestion } from './parallel-text.js?v=20261227c';

const LETTERS_4 = ['A', 'B', 'C', 'D'];
const LETTERS_3 = ['A', 'B', 'C'];

export class EtsLcController {
    constructor({ store, saveStore, onOpenConfirm }) {
        this.store = store;
        this.saveStore = saveStore;
        this.onOpenConfirm = onOpenConfirm;
        this.manifestTests = [];
        this.loadedTests = new Map();
        this.activeTestId = null;

        this.currentPage = 1;
        this.currentTranscriptPage = 1;
        this.docTab = 'question'; // 'question' | 'transcript'
        this.zoomPercent = 100;
        this.omrFilter = 'all'; // 'all' | 'p1' | 'p2' | 'p3' | 'p4' | 'unanswered' | 'wrong'
        this.mobileTab = 'doc'; // 'doc' | 'omr'
        this.quickQ = 1;
        this.quickFillCollapsed = false;
        this.lastQuickFeedback = null;

        this.currentTrackIdx = 0;
        this.autoAdvance = true;
        this.playbackRate = 1.0;

        this.timerInterval = null;
        this.secondsLeft = 45 * 60;
    }

    setManifestTests(tests) {
        this.manifestTests = tests || [];
        if (!this.activeTestId && this.manifestTests.length > 0) {
            this.activeTestId = this.manifestTests[0].id;
        }
    }

    getProgress(testId = this.activeTestId) {
        if (!this.store.etsLc[testId]) {
            this.store.etsLc[testId] = {
                answers: {},
                submitted: false,
                mode: 'test',
                lastPage: 1,
                lastTrackIdx: 0,
                elapsedSeconds: 0,
                bestScore: null
            };
        }
        return this.store.etsLc[testId];
    }

    canViewTranscript() {
        const prog = this.getProgress();
        return prog.mode === 'practice' || prog.submitted;
    }

    isTranscriptView() {
        return this.docTab === 'transcript' && this.canViewTranscript();
    }

    isAnswerRevealed(qNum) {
        const prog = this.getProgress();
        return prog.submitted || (prog.mode === 'practice' && Boolean(prog.answers[String(qNum)]));
    }

    /** Page shown in the doc pane; the EN/VI transcript has one page per track. */
    getCurrentPage() {
        if (!this.isTranscriptView()) return this.currentPage;
        const test = this.loadedTests.get(this.activeTestId);
        return test?.transcript ? this.currentTrackIdx + 1 : this.currentTranscriptPage;
    }

    async loadTest(testId) {
        this.stopAllAudioAndTimers();
        this.activeTestId = testId;

        if (!this.loadedTests.has(testId)) {
            const meta = this.manifestTests.find(t => t.id === testId);
            if (!meta) throw new Error(`Không tìm thấy đề Listening ${testId}`);
            this.loadedTests.set(testId, await loadLcTest(meta));
        }

        const test = this.loadedTests.get(testId);
        const prog = this.getProgress(testId);
        this.currentPage = prog.lastPage || 1;
        this.currentTrackIdx = prog.lastTrackIdx || 0;
        this.currentTranscriptPage = estimateTranscriptPage(test.tracks[this.currentTrackIdx], test.transcriptPages.length);
        this.docTab = 'question';
        this.omrFilter = 'all';
        this.quickQ = test?.tracks?.[this.currentTrackIdx]?.questions?.[0] || 1;
        this.lastQuickFeedback = null;

        if (prog.mode === 'test' && !prog.submitted) {
            this.secondsLeft = Math.max(60, 45 * 60 - (prog.elapsedSeconds || 0));
            this.startTimer();
        }
        this.render();
    }

    stopAllAudioAndTimers() {
        this.stopTimer();
        releaseWakeLock();
        const audio = document.getElementById('ets-lc-audio');
        if (audio && !audio.paused) audio.pause();
    }

    startTimer() {
        this.stopTimer();
        this.timerInterval = setInterval(() => {
            const prog = this.getProgress();
            if (prog.mode !== 'test' || prog.submitted) {
                this.stopTimer();
                return;
            }
            this.secondsLeft = Math.max(0, this.secondsLeft - 1);
            prog.elapsedSeconds = 45 * 60 - this.secondsLeft;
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
        const el = document.getElementById('ets-lc-timer');
        const elMob = document.getElementById('ets-lc-timer-mob');
        if (el) el.textContent = text;
        if (elMob) elMob.textContent = text;
    }

    setPage(pageNum) {
        const test = this.loadedTests.get(this.activeTestId);
        if (!test) return;
        if (this.isTranscriptView()) {
            if (test.transcript) {
                this.selectTrack(pageNum - 1, this.isAudioPlaying());
                return;
            }
            this.currentTranscriptPage = Math.max(1, Math.min(test.transcriptPages.length, pageNum));
        } else {
            this.currentPage = Math.max(1, Math.min(test.pages.length, pageNum));
            const prog = this.getProgress();
            prog.lastPage = this.currentPage;
            this.saveStore(this.store);
        }
        this.renderPageImageOnly();
        this.prefetchAdjacentPages(test);
    }

    prefetchAdjacentPages(test) {
        const isTr = this.isTranscriptView();
        if (isTr && test.transcript) return;
        const list = isTr ? test.transcriptPages : test.pages;
        const cur = this.getCurrentPage();
        [cur + 1, cur - 1].forEach(p => {
            if (p >= 1 && p <= list.length) {
                const img = new Image();
                img.src = list[p - 1];
            }
        });
    }

    syncDocToTrack(test, idx) {
        const track = test.tracks[idx];
        const prog = this.getProgress();
        this.currentTrackIdx = idx;
        this.currentPage = track.page;
        this.currentTranscriptPage = estimateTranscriptPage(track, test.transcriptPages.length);
        prog.lastTrackIdx = idx;
        prog.lastPage = track.page;
        this.saveStore(this.store);
    }

    selectTrack(idx, autoPlay = false) {
        const test = this.loadedTests.get(this.activeTestId);
        if (!test || idx < 0 || idx >= test.tracks.length) return;

        const track = test.tracks[idx];
        if (track.questions?.length && !track.questions.includes(this.quickQ)) {
            this.quickQ = track.questions[0];
        }
        this.syncDocToTrack(test, idx);

        this.updateAudioBar(test, autoPlay);
        this.renderPageImageOnly();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
    }

    updateAudioBar(test, autoPlay = false) {
        const track = test.tracks[this.currentTrackIdx];
        const audio = document.getElementById('ets-lc-audio');
        const label = document.getElementById('ets-lc-track-label');
        const prevBtn = document.getElementById('ets-lc-track-prev');
        const nextBtn = document.getElementById('ets-lc-track-next');
        if (!track || !audio) return;

        if (label) {
            label.textContent = `T${this.currentTrackIdx + 1}/${test.tracks.length} • ${track.label} (P${track.part})`;
        }
        if (prevBtn) prevBtn.disabled = this.currentTrackIdx === 0;
        if (nextBtn) nextBtn.disabled = this.currentTrackIdx === test.tracks.length - 1;

        if (audio.getAttribute('src') !== track.audio) {
            audio.src = track.audio;
            audio.playbackRate = this.playbackRate;
            syncAudioDeckProgress('ets-lc', audio);
        }
        if (autoPlay) {
            audio.play().catch(() => {});
        }
    }

    isAudioPlaying() {
        const audio = document.getElementById('ets-lc-audio');
        return Boolean(audio && !audio.paused);
    }

    selectAnswer(qNum, letter) {
        const prog = this.getProgress();
        if (prog.mode === 'test' && prog.submitted) {
            if (this.isTranscriptView()) this.openQuestion(qNum, this.isAudioPlaying());
            return;
        }
        prog.answers[String(qNum)] = letter;
        this.saveStore(this.store);
        if (this.isTranscriptView()) this.followQuestion(qNum);
        this.renderOmrOnly();
        this.renderQuickFillOnly();
    }

    /** Open the track of a question; on mobile this also switches to the doc tab. */
    openQuestion(qNum, autoPlay) {
        const test = this.loadedTests.get(this.activeTestId);
        const trackIdx = test.tracks.findIndex(t => t.questions.includes(qNum));
        this.quickQ = qNum;
        if (isMobileViewport() && this.mobileTab !== 'doc') {
            this.mobileTab = 'doc';
            this.syncDocToTrack(test, trackIdx);
            this.render();
            this.updateAudioBar(test, autoPlay);
        } else {
            this.selectTrack(trackIdx, autoPlay);
        }
        if (this.isTranscriptView()) scrollToQuestion('ets-lc-doc-stage', qNum, 'nearest');
    }

    /**
     * Refresh the transcript on the question being answered. While audio plays, the transcript
     * stays on the playing track so that answering an earlier question does not cut it off.
     */
    followQuestion(qNum) {
        const test = this.loadedTests.get(this.activeTestId);
        const trackIdx = test.tracks.findIndex(t => t.questions.includes(qNum));
        if (trackIdx === this.currentTrackIdx) {
            const stage = document.getElementById('ets-lc-doc-stage');
            const { scrollTop } = stage;
            this.renderPageImageOnly();
            stage.scrollTop = scrollTop;
        } else if (this.isAudioPlaying()) {
            return;
        } else {
            this.syncDocToTrack(test, trackIdx);
            this.updateAudioBar(test);
            this.renderPageImageOnly();
        }
        scrollToQuestion('ets-lc-doc-stage', qNum, 'nearest');
    }

    submitTest() {
        this.stopAllAudioAndTimers();
        const test = this.loadedTests.get(this.activeTestId);
        const prog = this.getProgress();
        if (!test) return;

        prog.submitted = true;
        const score = this.computeStats(test, prog).totalCorrect;
        if (prog.bestScore === null || score > prog.bestScore) {
            prog.bestScore = score;
        }
        this.saveStore(this.store);
        this.render();
    }

    resetCurrentTest() {
        const prog = this.getProgress();
        prog.answers = {};
        prog.submitted = false;
        prog.elapsedSeconds = 0;
        prog.lastPage = 1;
        prog.lastTrackIdx = 0;
        this.docTab = 'question';
        this.currentPage = 1;
        this.currentTranscriptPage = 1;
        this.currentTrackIdx = 0;
        this.quickQ = 1;
        this.lastQuickFeedback = null;
        this.secondsLeft = 45 * 60;
        this.omrFilter = 'all';
        this.saveStore(this.store);
        if (prog.mode === 'test') this.startTimer();
        this.render();
    }

    computeStats(test, prog) {
        const partRanges = {
            1: [1, 6],
            2: [7, 31],
            3: [32, 70],
            4: [71, 100]
        };
        const breakdown = {
            1: { right: 0, total: 6 },
            2: { right: 0, total: 25 },
            3: { right: 0, total: 39 },
            4: { right: 0, total: 30 }
        };
        let totalCorrect = 0;
        let answeredCount = 0;

        for (let q = 1; q <= 100; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            if (chosen) answeredCount++;
            if (chosen && chosen === test.answers[key]) {
                totalCorrect++;
                for (const [p, [min, max]] of Object.entries(partRanges)) {
                    if (q >= min && q <= max) breakdown[p].right++;
                }
            }
        }
        return { totalCorrect, answeredCount, breakdown };
    }

    render() {
        const container = document.getElementById('ets-lc-container');
        const test = this.loadedTests.get(this.activeTestId);
        if (!container || !test) return;

        const prog = this.getProgress();
        const stats = this.computeStats(test, prog);

        const testOptions = this.manifestTests.map(t => {
            const p = this.store.etsLc[t.id];
            const badge = p?.bestScore !== null && p?.bestScore !== undefined ? ` (${p.bestScore}/100)` : '';
            return `<option value="${t.id}" ${t.id === this.activeTestId ? 'selected' : ''}>${t.title}${badge}</option>`;
        }).join('');

        const activeTrack = test.tracks[this.currentTrackIdx] || test.tracks[0];

        container.innerHTML = `
            <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3.5 shadow-2xs space-y-2">
                <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                        <select id="ets-lc-test-select" aria-label="Chọn đề ETS 2026 Listening" class="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                            ${testOptions}
                        </select>

                        <div class="flex items-center justify-between w-full sm:w-auto gap-2">
                            <div class="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                                <button id="ets-lc-mode-test" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${prog.mode === 'test' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    Thi 45p
                                </button>
                                <button id="ets-lc-mode-practice" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${prog.mode === 'practice' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    Chấm từng câu
                                </button>
                            </div>

                            <div class="flex md:hidden items-center gap-1.5 shrink-0">
                                ${prog.mode === 'test' ? `
                                    <span id="ets-lc-timer-mob" class="font-mono font-bold text-xs text-amber-600 dark:text-amber-400 px-2 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                                        45:00
                                    </span>
                                ` : ''}
                                ${prog.mode === 'test' && !prog.submitted ? `
                                    <button id="ets-lc-btn-submit-mob" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">
                                        Nộp (${stats.answeredCount})
                                    </button>
                                ` : `
                                    <button id="ets-lc-btn-reset-mob" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                        <i class="fa-solid fa-rotate-right"></i>
                                    </button>
                                `}
                            </div>
                        </div>
                    </div>

                    <div class="hidden md:flex items-center justify-end gap-2 shrink-0">
                        ${prog.mode === 'test' ? `
                            <span id="ets-lc-timer" class="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                                45:00
                            </span>
                        ` : ''}

                        ${prog.mode === 'test' && !prog.submitted ? `
                            <button id="ets-lc-btn-submit" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors">
                                Nộp bài (${stats.answeredCount}/100)
                            </button>
                        ` : `
                            <button id="ets-lc-btn-reset" class="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors">
                                <i class="fa-solid fa-rotate-right mr-1"></i> Làm lại đề
                            </button>
                        `}
                    </div>
                </div>

                ${renderCompactAudioDeck({
                    idPrefix: 'ets-lc',
                    trackIdx: this.currentTrackIdx,
                    totalTracks: test.tracks.length,
                    track: activeTrack,
                    autoAdvance: this.autoAdvance,
                    playbackRate: this.playbackRate
                })}
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-4 items-start">
                <!-- LEFT: Question / Transcript Viewer -->
                <section id="ets-lc-doc-pane" class="${this.mobileTab === 'doc' ? 'flex' : 'hidden'} md:flex md:col-span-7 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs md:h-[calc(100vh-13rem)]">
                    <div id="ets-lc-doc-toolbar" class="p-2 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-2 shrink-0"></div>
                    <div id="ets-lc-doc-stage" class="ets-page-stage flex-1 overflow-auto bg-slate-200/70 dark:bg-slate-950 p-1.5 sm:p-4 flex justify-center items-start"></div>
                </section>

                <!-- RIGHT: Interactive OMR 1-100 -->
                <section id="ets-lc-omr-pane" class="${this.mobileTab === 'omr' ? 'flex' : 'hidden'} md:flex md:col-span-5 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs md:h-[calc(100vh-13rem)]">
                    <div id="ets-lc-omr-header" class="p-2.5 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 space-y-2 shrink-0"></div>
                    <div id="ets-lc-omr-list" class="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2"></div>
                </section>
            </div>

            <!-- Sticky Mobile Bottom Dock for ETS Listening -->
            <nav class="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg">
                ${this.mobileTab === 'doc' ? '<div id="ets-lc-qf-bar"></div>' : ''}
                <div class="px-3 pt-1.5 pb-safe flex items-center gap-2">
                    <button id="ets-lc-mob-play" class="h-10 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0" aria-label="Phát hoặc tạm dừng audio">
                        <i class="fa-solid fa-play"></i> <span>Phát</span>
                    </button>
                    <button id="ets-lc-mob-doc" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 ${this.mobileTab === 'doc' ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-regular fa-file-image"></i> <span>${this.isTranscriptView() ? 'Script' : 'Đề'} (${this.getCurrentPage()})</span>
                    </button>
                    <button id="ets-lc-mob-omr" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 ${this.mobileTab === 'omr' ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/100)</span>
                    </button>
                </div>
            </nav>
        `;

        this.bindEvents(test, prog, stats);
        this.updateTimerBadge();
        this.updateAudioBar(test, false);
        this.renderPageImageOnly();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
        this.prefetchAdjacentPages(test);
    }

    bindEvents(test, prog, stats) {
        document.getElementById('ets-lc-test-select')?.addEventListener('change', (e) => {
            this.loadTest(e.target.value);
        });

        document.getElementById('ets-lc-mode-test')?.addEventListener('click', () => {
            if (prog.mode === 'test') return;
            prog.mode = 'test';
            if (!prog.submitted) this.docTab = 'question';
            this.lastQuickFeedback = null;
            this.saveStore(this.store);
            if (!prog.submitted) {
                this.secondsLeft = Math.max(60, 45 * 60 - (prog.elapsedSeconds || 0));
                this.startTimer();
            }
            this.render();
        });

        document.getElementById('ets-lc-mode-practice')?.addEventListener('click', () => {
            if (prog.mode === 'practice') return;
            this.stopTimer();
            prog.mode = 'practice';
            this.saveStore(this.store);
            this.render();
        });

        const submitHandler = () => {
            this.onOpenConfirm(
                'Nộp bài ETS Listening?',
                `Bạn đã tô ${stats.answeredCount}/100 câu. Chấm điểm ngay theo đáp án gốc ETS 2026?`,
                () => this.submitTest()
            );
        };
        const resetHandler = () => {
            this.onOpenConfirm(
                'Làm lại đề Listening này?',
                'Toàn bộ đáp án đã tô cho đề này sẽ bị xóa về 0 (điểm cao nhất vẫn được giữ lại).',
                () => this.resetCurrentTest()
            );
        };
        document.getElementById('ets-lc-btn-submit')?.addEventListener('click', submitHandler);
        document.getElementById('ets-lc-btn-submit-mob')?.addEventListener('click', submitHandler);
        document.getElementById('ets-lc-btn-reset')?.addEventListener('click', resetHandler);
        document.getElementById('ets-lc-btn-reset-mob')?.addEventListener('click', resetHandler);

        const togglePlay = () => {
            const audio = document.getElementById('ets-lc-audio');
            if (!audio) return;
            if (audio.paused) {
                const track = test.tracks[this.currentTrackIdx];
                if (track && !this.isTranscriptView() && this.currentPage !== track.page) {
                    this.setPage(track.page);
                }
                audio.play().catch(() => {});
            } else {
                audio.pause();
            }
        };

        bindCompactAudioDeck({
            idPrefix: 'ets-lc',
            controller: this,
            totalTracks: test.tracks.length,
            togglePlay
        });
        document.getElementById('ets-lc-mob-play')?.addEventListener('click', togglePlay);

        document.getElementById('ets-lc-mob-doc')?.addEventListener('click', () => {
            this.mobileTab = 'doc';
            this.render();
        });
        document.getElementById('ets-lc-mob-omr')?.addEventListener('click', () => {
            this.mobileTab = 'omr';
            this.render();
        });
    }

    renderQuickFillOnly() {
        const bar = document.getElementById('ets-lc-qf-bar');
        const test = this.loadedTests.get(this.activeTestId);
        if (!bar || !test || this.mobileTab !== 'doc') return;

        const prog = this.getProgress();
        const q = Math.max(1, Math.min(100, this.quickQ));
        const key = String(q);
        const chosen = prog.answers[key];
        const correct = test.answers[key];
        const reveal = (prog.mode === 'practice' && Boolean(chosen)) || prog.submitted;
        const locked = prog.mode === 'test' && prog.submitted;

        bar.innerHTML = renderQuickFillMarkup({
            idPrefix: 'ets-lc',
            qNum: q,
            minQ: 1,
            maxQ: 100,
            chosen,
            correct,
            reveal,
            locked,
            lastFeedback: this.lastQuickFeedback,
            collapsed: this.quickFillCollapsed
        });

        bindQuickFillEvents({
            idPrefix: 'ets-lc',
            minQ: 1,
            maxQ: 100,
            controller: this,
            onStep: (delta) => {
                this.quickQ = Math.max(1, Math.min(100, this.quickQ + delta));
                if (this.isTranscriptView()) {
                    this.followQuestion(this.quickQ);
                    this.renderOmrOnly();
                }
                this.renderQuickFillOnly();
            },
            onSelect: (letter) => {
                if (locked) return;
                if (prog.mode === 'practice') {
                    this.lastQuickFeedback = { q, isRight: letter === correct, correct };
                } else {
                    this.lastQuickFeedback = null;
                }
                const nextQ = Math.min(100, q + 1);
                this.quickQ = nextQ;
                this.selectAnswer(q, letter);
            }
        });
    }

    renderPageImageOnly() {
        const test = this.loadedTests.get(this.activeTestId);
        const toolbar = document.getElementById('ets-lc-doc-toolbar');
        const stage = document.getElementById('ets-lc-doc-stage');
        if (!test || !toolbar || !stage) return;

        const isTr = this.isTranscriptView();
        const isText = isTr && Boolean(test.transcript);
        const list = isText ? test.tracks : (isTr ? test.transcriptPages : test.pages);
        const curPage = this.getCurrentPage();

        document.getElementById('ets-lc-omr-list')?.classList.toggle('omr-rows-clickable', isTr);

        const mobDocBtn = document.getElementById('ets-lc-mob-doc');
        if (mobDocBtn) {
            mobDocBtn.innerHTML = `<i class="fa-regular fa-file-image"></i> <span>${isTr ? `Script (${curPage}/${list.length})` : `Đề (${curPage}/${list.length})`}</span>`;
        }

        toolbar.innerHTML = `
            <div class="flex items-center gap-1">
                <button id="ets-lc-prev-page" ${curPage <= 1 ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <span class="px-2 text-xs font-bold text-slate-700 dark:text-slate-200">${isTr ? 'Script' : 'Trang'} ${curPage}/${list.length}</span>
                <button id="ets-lc-next-page" ${curPage >= list.length ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </div>

            <div class="flex items-center gap-1">
                <button id="ets-lc-doc-q" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${!isTr ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">Đề thi</button>
                ${renderLockableTabButton({ id: 'ets-lc-doc-tr', label: 'Transcript', active: isTr, locked: !this.canViewTranscript() })}
            </div>

            <div class="flex items-center gap-1">
                ${isText ? renderTranscriptPartPills(test.tracks, this.currentTrackIdx, 'data-lc-jump') : isTr ? `
                    <button data-lc-jump="1" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage <= 2 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P1</button>
                    <button data-lc-jump="3" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 3 && curPage <= 7 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P2</button>
                    <button data-lc-jump="8" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 8 && curPage <= 19 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P3</button>
                    <button data-lc-jump="20" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 20 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P4</button>
                ` : `
                    <button data-lc-jump="2" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 1 && curPage <= 4 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P1</button>
                    <button data-lc-jump="5" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage === 5 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P2</button>
                    <button data-lc-jump="6" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 6 && curPage <= 9 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P3</button>
                    <button data-lc-jump="10" class="px-2 py-1 rounded-lg text-[11px] font-bold ${curPage >= 10 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P4</button>
                `}
            </div>

            <div class="flex items-center gap-1">
                ${isText ? '' : renderZoomButtons(this.zoomPercent, 'data-lc-zoom')}
            </div>
        `;

        if (isText) {
            const track = test.tracks[this.currentTrackIdx];
            stage.innerHTML = renderTranscriptText({
                track,
                segment: test.transcript[track.id],
                answers: this.getProgress().answers,
                correctAnswers: test.answers,
                isRevealed: (q) => this.isAnswerRevealed(q)
            });
        } else {
            const widthCls = this.zoomPercent === 100 ? 'w-full max-w-[780px]' : 'max-w-none';
            const inlineStyle = this.zoomPercent === 100 ? '' : `style="width: ${this.zoomPercent}%"`;
            stage.innerHTML = `<img src="${list[curPage - 1]}" alt="${test.title} ${isTr ? 'transcript' : 'trang'} ${curPage}" class="${widthCls} h-auto rounded-lg shadow-md bg-white" ${inlineStyle}>`;
        }
        stage.scrollTop = 0;

        const isTextView = () => this.isTranscriptView() && Boolean(this.loadedTests.get(this.activeTestId).transcript);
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

        document.getElementById('ets-lc-prev-page')?.addEventListener('click', () => this.setPage(curPage - 1));
        document.getElementById('ets-lc-next-page')?.addEventListener('click', () => this.setPage(curPage + 1));
        document.getElementById('ets-lc-doc-q')?.addEventListener('click', () => {
            this.docTab = 'question';
            this.renderPageImageOnly();
            this.prefetchAdjacentPages(test);
        });
        document.getElementById('ets-lc-doc-tr')?.addEventListener('click', () => {
            this.docTab = 'transcript';
            this.renderPageImageOnly();
            this.prefetchAdjacentPages(test);
        });
        toolbar.querySelectorAll('[data-lc-jump]').forEach(btn => {
            btn.addEventListener('click', () => this.setPage(parseInt(btn.dataset.lcJump, 10)));
        });
        toolbar.querySelectorAll('[data-lc-zoom]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.zoomPercent = parseInt(btn.dataset.lcZoom, 10);
                this.renderPageImageOnly();
            });
        });
    }

    renderOmrOnly() {
        const test = this.loadedTests.get(this.activeTestId);
        const headerEl = document.getElementById('ets-lc-omr-header');
        const listEl = document.getElementById('ets-lc-omr-list');
        if (!test || !headerEl || !listEl) return;

        const prog = this.getProgress();
        const stats = this.computeStats(test, prog);
        const activeTrack = test.tracks[this.currentTrackIdx];
        const activeQuestions = new Set(activeTrack?.questions || []);

        const mobOmrBtn = document.getElementById('ets-lc-mob-omr');
        if (mobOmrBtn) {
            mobOmrBtn.innerHTML = `<i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/100)</span>`;
        }
        const submitBtn = document.getElementById('ets-lc-btn-submit');
        if (submitBtn) submitBtn.textContent = `Nộp bài (${stats.answeredCount}/100)`;
        const submitMobBtn = document.getElementById('ets-lc-btn-submit-mob');
        if (submitMobBtn) submitMobBtn.textContent = `Nộp (${stats.answeredCount})`;

        const scoreBanner = prog.submitted ? `
            <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
                <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-emerald-800 dark:text-emerald-300">Kết quả: ${stats.totalCorrect}/100 câu đúng (${stats.totalCorrect}%)</span>
                    <span class="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Tốt nhất: ${prog.bestScore ?? stats.totalCorrect}/100</span>
                </div>
                <div class="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <span>P1: ${stats.breakdown[1].right}/6</span> •
                    <span>P2: ${stats.breakdown[2].right}/25</span> •
                    <span>P3: ${stats.breakdown[3].right}/39</span> •
                    <span>P4: ${stats.breakdown[4].right}/30</span>
                </div>
            </div>
        ` : '';

        const filters = [
            ['all', 'Tất cả (100)'],
            ['p1', 'P1 (6)'],
            ['p2', 'P2 (25)'],
            ['p3', 'P3 (39)'],
            ['p4', 'P4 (30)'],
            ['unanswered', 'Chưa tô'],
            ...(prog.submitted || prog.mode === 'practice' ? [['wrong', 'Câu sai']] : [])
        ];

        headerEl.innerHTML = `
            ${scoreBanner}
            <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-slate-800 dark:text-white">OMR 1–100</span>
                <span class="font-semibold text-blue-600 dark:text-blue-400">${stats.answeredCount}/100</span>
            </div>
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                ${filters.map(([key, label]) => `
                    <button data-lc-filter="${key}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${this.omrFilter === key ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">
                        ${label}
                    </button>
                `).join('')}
            </div>
        `;

        headerEl.querySelectorAll('[data-lc-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.omrFilter = btn.dataset.lcFilter;
                this.renderOmrOnly();
            });
        });

        const rows = [];
        for (let q = 1; q <= 100; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            const correct = test.answers[key];
            const reveal = (prog.mode === 'practice' && Boolean(chosen)) || prog.submitted;

            if (this.omrFilter === 'p1' && q > 6) continue;
            if (this.omrFilter === 'p2' && (q < 7 || q > 31)) continue;
            if (this.omrFilter === 'p3' && (q < 32 || q > 70)) continue;
            if (this.omrFilter === 'p4' && q < 71) continue;
            if (this.omrFilter === 'unanswered' && chosen) continue;
            if (this.omrFilter === 'wrong' && (!reveal || chosen === correct)) continue;

            const letters = (q >= 7 && q <= 31) ? LETTERS_3 : LETTERS_4;
            const bubbles = letters.map(letter => {
                const isSelected = chosen === letter;
                const isRightAns = correct === letter;
                let cls = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400';

                if (reveal) {
                    if (isRightAns) cls = 'border-emerald-600 bg-emerald-600 text-white';
                    else if (isSelected) cls = 'border-rose-600 bg-rose-600 text-white';
                    else cls = 'border-slate-200/70 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400';
                } else if (isSelected) {
                    cls = 'border-blue-600 bg-blue-600 text-white';
                }

                return `<button data-lc-q="${q}" data-lc-letter="${letter}" class="omr-bubble w-8 h-8 lg:w-9 lg:h-9 rounded-full border text-xs font-bold flex items-center justify-center ${cls}">${letter}</button>`;
            }).join('');

            const isCurrentTrackQ = activeQuestions.has(q);
            const rowRing = isCurrentTrackQ
                ? 'border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-850/70';

            const statusBadge = reveal
                ? (chosen === correct
                    ? '<i class="fa-solid fa-circle-check text-emerald-500 text-sm"></i>'
                    : `<span class="text-[11px] font-bold text-rose-600 dark:text-rose-400">ĐA: ${correct}</span>`)
                : (isCurrentTrackQ ? '<i class="fa-solid fa-volume-high text-blue-500 text-xs"></i>' : '');

            rows.push(`
                <div data-omr-row="${q}" class="flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-2 rounded-xl border ${rowRing}">
                    <button data-lc-q-play="${q}" class="w-8 sm:w-10 text-left text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:text-blue-600 shrink-0" title="Nghe & mở trang câu ${q}">
                        ${q}
                    </button>
                    <div data-omr-bubbles class="flex items-center gap-1.5 sm:gap-2">${bubbles}</div>
                    <div class="w-11 sm:w-12 text-right shrink-0">${statusBadge}</div>
                </div>
            `);
        }

        listEl.innerHTML = rows.length > 0
            ? rows.join('')
            : '<div class="py-10 text-center text-xs text-slate-400">Không có câu nào khớp bộ lọc hiện tại.</div>';

        listEl.querySelectorAll('[data-lc-q]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.selectAnswer(Number(btn.dataset.lcQ), btn.dataset.lcLetter);
            });
        });

        listEl.querySelectorAll('[data-lc-q-play]').forEach(btn => {
            btn.addEventListener('click', () => this.openQuestion(Number(btn.dataset.lcQPlay), true));
        });
        bindOmrRows(listEl, {
            isTextView: () => this.isTranscriptView(),
            onOpen: (qNum) => this.openQuestion(qNum, this.isAudioPlaying())
        });
    }
}
