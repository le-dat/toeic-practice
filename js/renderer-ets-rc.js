import {
    isMobileViewport,
    renderZoomButtons,
    bindDocStageGestures,
    renderQuickFillMarkup,
    bindQuickFillEvents,
    bindOmrRows
} from './ets-shared.js?v=20261227c';
import {
    loadRcTest,
    findGroupIndex,
    rcPageForQuestion,
    renderTranslationText
} from './rc-translation.js?v=20261227c';
import { renderLockableTabButton, scrollToQuestion } from './parallel-text.js?v=20261227c';

const LETTERS = ['A', 'B', 'C', 'D'];

export class EtsRcController {
    constructor({ store, saveStore, onOpenConfirm }) {
        this.store = store;
        this.saveStore = saveStore;
        this.onOpenConfirm = onOpenConfirm;
        this.manifestTests = [];
        this.loadedTests = new Map();
        this.activeTestId = null;
        this.currentPage = 1;
        this.docTab = 'question'; // 'question' | 'translation'
        this.zoomPercent = 100;
        this.omrFilter = 'all'; // 'all' | 'p5' | 'p6' | 'p7' | 'unanswered' | 'wrong'
        this.mobileTab = 'doc'; // 'doc' | 'omr'
        this.quickQ = 101;
        this.quickFillCollapsed = false;
        this.lastQuickFeedback = null;
        this.timerInterval = null;
        this.secondsLeft = 75 * 60;
        this.startedAt = null;
    }

    setManifestTests(tests) {
        this.manifestTests = tests || [];
        if (!this.activeTestId && this.manifestTests.length > 0) {
            this.activeTestId = this.manifestTests[0].id;
        }
    }

    getProgress(testId = this.activeTestId) {
        if (!this.store.etsRc[testId]) {
            this.store.etsRc[testId] = {
                answers: {},
                submitted: false,
                mode: 'test',
                lastPage: 1,
                elapsedSeconds: 0,
                bestScore: null
            };
        }
        return this.store.etsRc[testId];
    }

    canViewTranslation() {
        const prog = this.getProgress();
        return prog.mode === 'practice' || prog.submitted;
    }

    isTranslationView() {
        const test = this.loadedTests.get(this.activeTestId);
        return this.docTab === 'translation' && this.canViewTranslation() && Boolean(test?.translation);
    }

    isAnswerRevealed(qNum) {
        const prog = this.getProgress();
        return prog.submitted || (prog.mode === 'practice' && Boolean(prog.answers[String(qNum)]));
    }

    /** Page shown in the doc pane; the translation has one page per question group. */
    getCurrentPage() {
        if (!this.isTranslationView()) return this.currentPage;
        return findGroupIndex(this.loadedTests.get(this.activeTestId).translation, this.currentPage) + 1;
    }

    async loadTest(testId) {
        this.stopTimer();
        this.activeTestId = testId;

        if (!this.loadedTests.has(testId)) {
            const meta = this.manifestTests.find(t => t.id === testId);
            if (!meta) throw new Error(`Không tìm thấy thông tin đề ${testId}`);
            this.loadedTests.set(testId, await loadRcTest(meta));
        }

        const prog = this.getProgress(testId);
        this.currentPage = prog.lastPage || 1;
        this.docTab = 'question';
        this.omrFilter = 'all';
        this.quickQ = 101;
        this.lastQuickFeedback = null;

        if (prog.mode === 'test' && !prog.submitted) {
            this.secondsLeft = Math.max(60, 75 * 60 - (prog.elapsedSeconds || 0));
            this.startTimer();
        }
        this.render();
    }

    startTimer() {
        this.stopTimer();
        this.startedAt = Date.now();
        this.timerInterval = setInterval(() => {
            const prog = this.getProgress();
            if (prog.mode !== 'test' || prog.submitted) {
                this.stopTimer();
                return;
            }
            this.secondsLeft = Math.max(0, this.secondsLeft - 1);
            prog.elapsedSeconds = 75 * 60 - this.secondsLeft;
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
        const el = document.getElementById('ets-rc-timer');
        const elMob = document.getElementById('ets-rc-timer-mob');
        if (el) el.textContent = text;
        if (elMob) elMob.textContent = text;
    }

    setPage(pageNum) {
        const test = this.loadedTests.get(this.activeTestId);
        if (!test) return;
        if (this.isTranslationView()) {
            const groups = test.translation;
            this.openPage(test, groups[Math.max(1, Math.min(groups.length, pageNum)) - 1].page);
        } else {
            this.openPage(test, Math.max(1, Math.min(test.pages.length, pageNum)));
        }
    }

    openPage(test, page) {
        this.currentPage = page;
        this.getProgress().lastPage = page;
        this.saveStore(this.store);
        this.renderPageImageOnly();
        this.prefetchAdjacentPages(test, page);
    }

    prefetchAdjacentPages(test, pageNum) {
        if (this.isTranslationView()) return;
        [pageNum + 1, pageNum - 1].forEach(p => {
            if (p >= 1 && p <= test.pages.length) {
                const img = new Image();
                img.src = test.pages[p - 1];
            }
        });
    }

    selectAnswer(qNum, letter) {
        const prog = this.getProgress();
        if (prog.mode === 'test' && prog.submitted) {
            if (this.isTranslationView()) this.openQuestion(qNum);
            return;
        }
        prog.answers[String(qNum)] = letter;
        this.saveStore(this.store);
        this.renderOmrOnly();
        this.renderQuickFillOnly();
        if (this.isTranslationView()) this.followQuestion(qNum);
    }

    /** Open the page of a question; on mobile this also switches to the doc tab. */
    openQuestion(qNum) {
        const test = this.loadedTests.get(this.activeTestId);
        const isTranslation = this.isTranslationView();
        const targetPage = rcPageForQuestion(test, qNum, isTranslation);
        this.quickQ = qNum;
        if (isMobileViewport() && this.mobileTab !== 'doc') {
            this.currentPage = targetPage;
            this.getProgress().lastPage = targetPage;
            this.saveStore(this.store);
            this.mobileTab = 'doc';
            this.render();
        } else {
            this.openPage(test, targetPage);
            this.renderQuickFillOnly();
        }
        if (isTranslation) scrollToQuestion('ets-doc-stage', qNum);
    }

    /** Refresh the translation on the question being answered, scrolling only when it is out of view. */
    followQuestion(qNum) {
        const test = this.loadedTests.get(this.activeTestId);
        const targetPage = rcPageForQuestion(test, qNum, true);
        if (test.translation[this.getCurrentPage() - 1].page === targetPage) {
            const stage = document.getElementById('ets-doc-stage');
            const { scrollTop } = stage;
            this.renderPageImageOnly();
            stage.scrollTop = scrollTop;
        } else {
            this.openPage(test, targetPage);
        }
        scrollToQuestion('ets-doc-stage', qNum, 'nearest');
    }

    submitTest() {
        this.stopTimer();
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
        this.docTab = 'question';
        this.currentPage = 1;
        this.quickQ = 101;
        this.lastQuickFeedback = null;
        this.secondsLeft = 75 * 60;
        this.omrFilter = 'all';
        this.saveStore(this.store);
        if (prog.mode === 'test') this.startTimer();
        this.render();
    }

    computeStats(test, prog) {
        const partRanges = {
            5: [101, 130],
            6: [131, 146],
            7: [147, 200]
        };
        const breakdown = { 5: { right: 0, total: 30 }, 6: { right: 0, total: 16 }, 7: { right: 0, total: 54 } };
        let totalCorrect = 0;
        let answeredCount = 0;

        for (let q = 101; q <= 200; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            if (chosen) answeredCount++;
            const isRight = chosen && chosen === test.answers[key];
            if (isRight) {
                totalCorrect++;
                for (const [p, [min, max]] of Object.entries(partRanges)) {
                    if (q >= min && q <= max) breakdown[p].right++;
                }
            }
        }
        return { totalCorrect, answeredCount, breakdown };
    }

    render() {
        const container = document.getElementById('ets-rc-container');
        const test = this.loadedTests.get(this.activeTestId);
        if (!container || !test) return;

        const prog = this.getProgress();
        const stats = this.computeStats(test, prog);

        const testOptions = this.manifestTests.map(t => {
            const p = this.store.etsRc[t.id];
            const badge = p?.bestScore !== null && p?.bestScore !== undefined ? ` (${p.bestScore}/100)` : '';
            return `<option value="${t.id}" ${t.id === this.activeTestId ? 'selected' : ''}>${t.title}${badge}</option>`;
        }).join('');

        container.innerHTML = `
            <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3.5 shadow-2xs space-y-2.5">
                <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2 min-w-0">
                        <select id="ets-rc-test-select" aria-label="Chọn đề ETS 2026 Reading" class="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                            ${testOptions}
                        </select>

                        <div class="flex items-center justify-between w-full sm:w-auto gap-2">
                            <div class="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                                <button id="ets-mode-test" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${prog.mode === 'test' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    Thi 75p
                                </button>
                                <button id="ets-mode-practice" class="whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${prog.mode === 'practice' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-300'}">
                                    Chấm từng câu
                                </button>
                            </div>

                            <div class="flex md:hidden items-center gap-1.5 shrink-0">
                                ${prog.mode === 'test' ? `
                                    <span id="ets-rc-timer-mob" class="font-mono font-bold text-xs text-amber-600 dark:text-amber-400 px-2 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                                        75:00
                                    </span>
                                ` : ''}
                                ${prog.mode === 'test' && !prog.submitted ? `
                                    <button id="ets-btn-submit-mob" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">
                                        Nộp (${stats.answeredCount})
                                    </button>
                                ` : `
                                    <button id="ets-btn-reset-mob" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                        <i class="fa-solid fa-rotate-right"></i>
                                    </button>
                                `}
                            </div>
                        </div>
                    </div>

                    <div class="hidden md:flex items-center justify-end gap-2 shrink-0">
                        ${prog.mode === 'test' ? `
                            <span id="ets-rc-timer" class="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60">
                                75:00
                            </span>
                        ` : ''}

                        ${prog.mode === 'test' && !prog.submitted ? `
                            <button id="ets-btn-submit" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors">
                                Nộp bài (${stats.answeredCount}/100)
                            </button>
                        ` : `
                            <button id="ets-btn-reset" class="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors">
                                <i class="fa-solid fa-rotate-right mr-1"></i> Làm lại đề
                            </button>
                        `}
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-4 items-start">
                <!-- LEFT: Document Image Viewer -->
                <section id="ets-doc-pane" class="${this.mobileTab === 'doc' ? 'flex' : 'hidden'} md:flex md:col-span-7 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs md:h-[calc(100vh-10.5rem)]">
                    <div id="ets-doc-toolbar" class="p-2 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-2 shrink-0"></div>
                    <div id="ets-doc-stage" class="ets-page-stage flex-1 overflow-auto bg-slate-200/70 dark:bg-slate-950 p-1.5 sm:p-4 flex justify-center items-start"></div>
                </section>

                <!-- RIGHT: Interactive OMR 101-200 -->
                <section id="ets-omr-pane" class="${this.mobileTab === 'omr' ? 'flex' : 'hidden'} md:flex md:col-span-5 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs md:h-[calc(100vh-10.5rem)]">
                    <div id="ets-omr-header" class="p-2.5 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 space-y-2 shrink-0"></div>
                    <div id="ets-omr-list" class="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2"></div>
                </section>
            </div>

            <!-- Sticky Mobile Bottom Dock for ETS Reading -->
            <nav class="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg">
                ${this.mobileTab === 'doc' ? '<div id="ets-rc-qf-bar"></div>' : ''}
                <div class="px-3 pt-1.5 pb-safe flex items-center gap-2">
                    <button id="ets-mob-tab-doc" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${this.mobileTab === 'doc' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-regular fa-file-image"></i> <span>${this.isTranslationView() ? 'Dịch' : 'Đề'} (${this.getCurrentPage()})</span>
                    </button>
                    <button id="ets-mob-tab-omr" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${this.mobileTab === 'omr' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/100)</span>
                    </button>
                </div>
            </nav>
        `;

        this.bindHeaderEvents(test, prog, stats);
        this.updateTimerBadge();
        this.renderPageImageOnly();
        this.renderOmrOnly();
        this.renderQuickFillOnly();
        this.prefetchAdjacentPages(test, this.currentPage);
    }

    bindHeaderEvents(test, prog, stats) {
        document.getElementById('ets-rc-test-select')?.addEventListener('change', (e) => {
            this.loadTest(e.target.value);
        });
        document.getElementById('ets-mode-test')?.addEventListener('click', () => {
            if (prog.mode === 'test') return;
            prog.mode = 'test';
            if (!prog.submitted) this.docTab = 'question';
            this.lastQuickFeedback = null;
            this.saveStore(this.store);
            if (!prog.submitted) {
                this.secondsLeft = Math.max(60, 75 * 60 - (prog.elapsedSeconds || 0));
                this.startTimer();
            }
            this.render();
        });
        document.getElementById('ets-mode-practice')?.addEventListener('click', () => {
            if (prog.mode === 'practice') return;
            this.stopTimer();
            prog.mode = 'practice';
            this.saveStore(this.store);
            this.render();
        });
        const submitHandler = () => {
            this.onOpenConfirm(
                'Nộp bài ETS Reading?',
                `Bạn đã tô ${stats.answeredCount}/100 câu. Chấm điểm ngay theo đáp án gốc ETS 2026?`,
                () => this.submitTest()
            );
        };
        const resetHandler = () => {
            this.onOpenConfirm(
                'Làm lại đề này?',
                'Toàn bộ đáp án đã tô cho đề này sẽ được xóa về 0 (điểm cao nhất vẫn được giữ lại).',
                () => this.resetCurrentTest()
            );
        };
        document.getElementById('ets-btn-submit')?.addEventListener('click', submitHandler);
        document.getElementById('ets-btn-submit-mob')?.addEventListener('click', submitHandler);
        document.getElementById('ets-btn-reset')?.addEventListener('click', resetHandler);
        document.getElementById('ets-btn-reset-mob')?.addEventListener('click', resetHandler);
        document.getElementById('ets-mob-tab-doc')?.addEventListener('click', () => {
            this.mobileTab = 'doc';
            this.render();
        });
        document.getElementById('ets-mob-tab-omr')?.addEventListener('click', () => {
            this.mobileTab = 'omr';
            this.render();
        });
    }

    renderQuickFillOnly() {
        const bar = document.getElementById('ets-rc-qf-bar');
        const test = this.loadedTests.get(this.activeTestId);
        if (!bar || !test || this.mobileTab !== 'doc') return;

        const prog = this.getProgress();
        const q = Math.max(101, Math.min(200, this.quickQ));
        const key = String(q);
        const chosen = prog.answers[key];
        const correct = test.answers[key];
        const reveal = (prog.mode === 'practice' && Boolean(chosen)) || prog.submitted;
        const locked = prog.mode === 'test' && prog.submitted;

        bar.innerHTML = renderQuickFillMarkup({
            idPrefix: 'ets-rc',
            qNum: q,
            minQ: 101,
            maxQ: 200,
            chosen,
            correct,
            reveal,
            locked,
            lastFeedback: this.lastQuickFeedback,
            collapsed: this.quickFillCollapsed
        });

        bindQuickFillEvents({
            idPrefix: 'ets-rc',
            minQ: 101,
            maxQ: 200,
            controller: this,
            onStep: (delta) => {
                this.quickQ = Math.max(101, Math.min(200, this.quickQ + delta));
                this.renderQuickFillOnly();
                if (this.isTranslationView()) this.followQuestion(this.quickQ);
            },
            onSelect: (letter) => {
                if (locked) return;
                if (prog.mode === 'practice') {
                    this.lastQuickFeedback = { q, isRight: letter === correct, correct };
                } else {
                    this.lastQuickFeedback = null;
                }
                this.quickQ = Math.min(200, q + 1);
                this.selectAnswer(q, letter);
            }
        });
    }

    renderPageImageOnly() {
        const test = this.loadedTests.get(this.activeTestId);
        const toolbar = document.getElementById('ets-doc-toolbar');
        const stage = document.getElementById('ets-doc-stage');
        if (!test || !toolbar || !stage) return;

        const isTranslation = this.isTranslationView();
        const list = isTranslation ? test.translation : test.pages;
        const curPage = this.getCurrentPage();

        const mobDocBtn = document.getElementById('ets-mob-tab-doc');
        if (mobDocBtn) {
            mobDocBtn.innerHTML = `<i class="fa-regular fa-file-image"></i> <span>${isTranslation ? 'Dịch' : 'Đề'} (${curPage}/${list.length})</span>`;
        }

        document.getElementById('ets-omr-list')?.classList.toggle('omr-rows-clickable', isTranslation);

        // Parts 5-6 have one group per page, so these numbers hold for pages and groups alike.
        const p5Active = curPage <= 3;
        const p6Active = curPage >= 4 && curPage <= 7;
        const p7Active = curPage >= 8;

        toolbar.innerHTML = `
            <div class="flex items-center gap-1">
                <button id="ets-prev-page" ${curPage <= 1 ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700" title="Trang trước">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <span class="px-2 text-xs font-bold text-slate-700 dark:text-slate-200">${isTranslation ? 'Dịch' : 'Trang'} ${curPage}/${list.length}</span>
                <button id="ets-next-page" ${curPage >= list.length ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700" title="Trang sau">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </div>

            ${test.translation ? `
                <div class="flex items-center gap-1">
                    <button id="ets-rc-doc-q" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${!isTranslation ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">Đề thi</button>
                    ${renderLockableTabButton({ id: 'ets-rc-doc-vi', label: test.explanations ? 'Dịch & giải thích' : 'Bản dịch', active: isTranslation, locked: !this.canViewTranslation() })}
                </div>
            ` : ''}

            <div class="flex items-center gap-1">
                <button data-jump-page="1" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p5Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P5</button>
                <button data-jump-page="4" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p6Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P6</button>
                <button data-jump-page="8" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p7Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P7</button>
            </div>

            <div class="flex items-center gap-1">
                ${isTranslation ? '' : renderZoomButtons(this.zoomPercent, 'data-zoom')}
            </div>
        `;

        if (isTranslation) {
            stage.innerHTML = renderTranslationText({
                group: list[curPage - 1],
                explanations: test.explanations,
                answers: this.getProgress().answers,
                correctAnswers: test.answers,
                isRevealed: (q) => this.isAnswerRevealed(q)
            });
        } else {
            const widthStyle = this.zoomPercent === 100 ? 'w-full max-w-[780px]' : 'max-w-none';
            const inlineStyle = this.zoomPercent === 100 ? '' : `style="width: ${this.zoomPercent}%"`;
            stage.innerHTML = `<img src="${list[curPage - 1]}" alt="${test.title} trang ${curPage}" class="${widthStyle} h-auto rounded-lg shadow-md bg-white" ${inlineStyle}>`;
        }
        stage.scrollTop = 0;

        bindDocStageGestures({
            stageEl: stage,
            getZoom: () => (this.isTranslationView() ? 100 : this.zoomPercent),
            onSetZoom: (z) => {
                if (this.isTranslationView()) return;
                this.zoomPercent = z;
                this.renderPageImageOnly();
            },
            onStepPage: (delta) => this.setPage(this.getCurrentPage() + delta)
        });

        document.getElementById('ets-prev-page')?.addEventListener('click', () => this.setPage(curPage - 1));
        document.getElementById('ets-next-page')?.addEventListener('click', () => this.setPage(curPage + 1));
        document.getElementById('ets-rc-doc-q')?.addEventListener('click', () => {
            this.docTab = 'question';
            this.renderPageImageOnly();
            this.prefetchAdjacentPages(test, this.currentPage);
        });
        document.getElementById('ets-rc-doc-vi')?.addEventListener('click', () => {
            this.docTab = 'translation';
            this.renderPageImageOnly();
        });
        toolbar.querySelectorAll('[data-jump-page]').forEach(btn => {
            btn.addEventListener('click', () => {
                const p = parseInt(btn.dataset.jumpPage, 10);
                if (p === 1 && this.quickQ > 130) this.quickQ = 101;
                else if (p === 4 && (this.quickQ < 131 || this.quickQ > 146)) this.quickQ = 131;
                else if (p === 8 && this.quickQ < 147) this.quickQ = 147;
                this.setPage(p);
                this.renderQuickFillOnly();
            });
        });
        toolbar.querySelectorAll('[data-zoom]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.zoomPercent = parseInt(btn.dataset.zoom, 10);
                this.renderPageImageOnly();
            });
        });
    }

    renderOmrOnly() {
        const test = this.loadedTests.get(this.activeTestId);
        const headerEl = document.getElementById('ets-omr-header');
        const listEl = document.getElementById('ets-omr-list');
        if (!test || !headerEl || !listEl) return;

        const prog = this.getProgress();
        const stats = this.computeStats(test, prog);

        const mobOmrBtn = document.getElementById('ets-mob-tab-omr');
        if (mobOmrBtn) {
            mobOmrBtn.innerHTML = `<i class="fa-solid fa-list-check"></i> <span>OMR (${stats.answeredCount}/100)</span>`;
        }
        const submitBtn = document.getElementById('ets-btn-submit');
        if (submitBtn) submitBtn.textContent = `Nộp bài (${stats.answeredCount}/100)`;
        const submitMobBtn = document.getElementById('ets-btn-submit-mob');
        if (submitMobBtn) submitMobBtn.textContent = `Nộp (${stats.answeredCount})`;

        const scoreBanner = prog.submitted ? `
            <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
                <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-emerald-800 dark:text-emerald-300">Kết quả: ${stats.totalCorrect}/100 câu đúng (${stats.totalCorrect}%)</span>
                    <span class="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Tốt nhất: ${prog.bestScore ?? stats.totalCorrect}/100</span>
                </div>
                <div class="flex items-center gap-3 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <span>P5: ${stats.breakdown[5].right}/30</span>
                    <span>•</span>
                    <span>P6: ${stats.breakdown[6].right}/16</span>
                    <span>•</span>
                    <span>P7: ${stats.breakdown[7].right}/54</span>
                </div>
            </div>
        ` : '';

        const filters = [
            ['all', 'Tất cả (100)'],
            ['p5', 'P5 (30)'],
            ['p6', 'P6 (16)'],
            ['p7', 'P7 (54)'],
            ['unanswered', 'Chưa tô'],
            ...(prog.submitted || prog.mode === 'practice' ? [['wrong', 'Câu sai']] : [])
        ];

        headerEl.innerHTML = `
            ${scoreBanner}
            <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-slate-800 dark:text-white">OMR 101–200</span>
                <span class="font-semibold text-blue-600 dark:text-blue-400">${stats.answeredCount}/100</span>
            </div>
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                ${filters.map(([key, label]) => `
                    <button data-omr-filter="${key}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${this.omrFilter === key ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">
                        ${label}
                    </button>
                `).join('')}
            </div>
        `;

        headerEl.querySelectorAll('[data-omr-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.omrFilter = btn.dataset.omrFilter;
                this.renderOmrOnly();
            });
        });

        const rows = [];
        for (let q = 101; q <= 200; q++) {
            const key = String(q);
            const chosen = prog.answers[key];
            const correct = test.answers[key];
            const reveal = (prog.mode === 'practice' && Boolean(chosen)) || prog.submitted;

            if (this.omrFilter === 'p5' && (q < 101 || q > 130)) continue;
            if (this.omrFilter === 'p6' && (q < 131 || q > 146)) continue;
            if (this.omrFilter === 'p7' && (q < 147 || q > 200)) continue;
            if (this.omrFilter === 'unanswered' && chosen) continue;
            if (this.omrFilter === 'wrong' && (!reveal || chosen === correct)) continue;

            const bubbles = LETTERS.map(letter => {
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

                return `
                    <button data-q="${q}" data-letter="${letter}" class="omr-bubble w-8 h-8 lg:w-9 lg:h-9 rounded-full border text-xs font-bold flex items-center justify-center ${cls}">
                        ${letter}
                    </button>
                `;
            }).join('');

            const statusBadge = reveal
                ? (chosen === correct
                    ? '<i class="fa-solid fa-circle-check text-emerald-500 text-sm"></i>'
                    : `<span class="text-[11px] font-bold text-rose-600 dark:text-rose-400">ĐA: ${correct}</span>`)
                : '';

            rows.push(`
                <div data-omr-row="${q}" class="flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-2 rounded-xl border border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-850/70">
                    <button data-q-jump="${q}" class="w-8 sm:w-10 text-left text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:text-blue-600 shrink-0" title="Mở trang chứa câu ${q}">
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

        listEl.querySelectorAll('[data-q]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.selectAnswer(Number(btn.dataset.q), btn.dataset.letter);
            });
        });

        listEl.querySelectorAll('[data-q-jump]').forEach(btn => {
            btn.addEventListener('click', () => this.openQuestion(Number(btn.dataset.qJump)));
        });
        bindOmrRows(listEl, {
            isTextView: () => this.isTranslationView(),
            onOpen: (qNum) => this.openQuestion(qNum)
        });
    }
}
