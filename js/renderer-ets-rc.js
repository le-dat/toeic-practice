import {
    estimateRcPage,
    isMobileViewport,
    renderQuickFillMarkup,
    bindQuickFillEvents
} from './ets-shared.js';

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

    async loadTest(testId) {
        this.stopTimer();
        this.activeTestId = testId;

        if (!this.loadedTests.has(testId)) {
            const meta = this.manifestTests.find(t => t.id === testId);
            if (!meta) throw new Error(`Không tìm thấy thông tin đề ${testId}`);
            const resp = await fetch(meta.path);
            if (!resp.ok) throw new Error(`Không tải được ${meta.path}`);
            this.loadedTests.set(testId, await resp.json());
        }

        const prog = this.getProgress(testId);
        this.currentPage = prog.lastPage || 1;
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
        const clamped = Math.max(1, Math.min(test.pages.length, pageNum));
        this.currentPage = clamped;
        const prog = this.getProgress();
        prog.lastPage = clamped;
        this.saveStore(this.store);
        this.renderPageImageOnly();
        this.prefetchAdjacentPages(test, clamped);
    }

    prefetchAdjacentPages(test, pageNum) {
        [pageNum + 1, pageNum - 1].forEach(p => {
            if (p >= 1 && p <= test.pages.length) {
                const img = new Image();
                img.src = test.pages[p - 1];
            }
        });
    }

    selectAnswer(qNum, letter) {
        const prog = this.getProgress();
        if (prog.mode === 'test' && prog.submitted) return;
        prog.answers[String(qNum)] = letter;
        this.saveStore(this.store);
        this.renderOmrOnly();
        this.renderQuickFillOnly();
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
                <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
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

                            <div class="flex lg:hidden items-center gap-1.5 shrink-0">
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

                    <div class="hidden lg:flex items-center justify-end gap-2 shrink-0">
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

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <!-- LEFT: Document Image Viewer -->
                <section id="ets-doc-pane" class="${this.mobileTab === 'doc' ? 'flex' : 'hidden'} lg:flex lg:col-span-7 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs lg:h-[calc(100vh-10.5rem)]">
                    <div id="ets-doc-toolbar" class="p-2 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex flex-wrap items-center justify-between gap-2 shrink-0"></div>
                    <div id="ets-doc-stage" class="ets-page-stage flex-1 overflow-auto bg-slate-200/70 dark:bg-slate-950 p-1.5 sm:p-4 flex justify-center items-start"></div>
                </section>

                <!-- RIGHT: Interactive OMR 101-200 -->
                <section id="ets-omr-pane" class="${this.mobileTab === 'omr' ? 'flex' : 'hidden'} lg:flex lg:col-span-5 flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs lg:h-[calc(100vh-10.5rem)]">
                    <div id="ets-omr-header" class="p-2.5 sm:p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 space-y-2 shrink-0"></div>
                    <div id="ets-omr-list" class="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2"></div>
                </section>
            </div>

            <!-- Sticky Mobile Bottom Dock for ETS Reading -->
            <nav class="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg">
                ${this.mobileTab === 'doc' ? '<div id="ets-rc-qf-bar"></div>' : ''}
                <div class="px-3 pt-1.5 pb-safe flex items-center gap-2">
                    <button id="ets-mob-tab-doc" class="flex-1 h-10 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${this.mobileTab === 'doc' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}">
                        <i class="fa-regular fa-file-image"></i> <span>Đề (${this.currentPage}/28)</span>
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

        const mobDocBtn = document.getElementById('ets-mob-tab-doc');
        if (mobDocBtn) {
            mobDocBtn.innerHTML = `<i class="fa-regular fa-file-image"></i> <span>Đề (${this.currentPage}/${test.pages.length})</span>`;
        }

        const p5Active = this.currentPage >= 1 && this.currentPage <= 3;
        const p6Active = this.currentPage >= 4 && this.currentPage <= 7;
        const p7Active = this.currentPage >= 8;

        toolbar.innerHTML = `
            <div class="flex items-center gap-1">
                <button id="ets-prev-page" ${this.currentPage <= 1 ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700" title="Trang trước">
                    <i class="fa-solid fa-chevron-left"></i>
                </button>
                <span class="px-2 text-xs font-bold text-slate-700 dark:text-slate-200">Trang ${this.currentPage}/${test.pages.length}</span>
                <button id="ets-next-page" ${this.currentPage >= test.pages.length ? 'disabled' : ''} class="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700" title="Trang sau">
                    <i class="fa-solid fa-chevron-right"></i>
                </button>
            </div>

            <div class="flex items-center gap-1">
                <button data-jump-page="1" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p5Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P5</button>
                <button data-jump-page="4" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p6Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P6</button>
                <button data-jump-page="8" class="px-2 py-1 rounded-lg text-[11px] font-bold ${p7Active ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}">P7</button>
            </div>

            <div class="flex items-center gap-1">
                <button data-zoom="100" class="px-2 py-1 rounded-lg text-[11px] font-semibold ${this.zoomPercent === 100 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">Fit</button>
                <button data-zoom="135" class="px-2 py-1 rounded-lg text-[11px] font-semibold ${this.zoomPercent === 135 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">135%</button>
                <button data-zoom="170" class="px-2 py-1 rounded-lg text-[11px] font-semibold ${this.zoomPercent === 170 ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">170%</button>
            </div>
        `;

        const imgSrc = test.pages[this.currentPage - 1];
        const widthStyle = this.zoomPercent === 100 ? 'w-full max-w-[780px]' : 'max-w-none';
        const inlineStyle = this.zoomPercent === 100 ? '' : `style="width: ${this.zoomPercent}%"`;
        stage.innerHTML = `<img src="${imgSrc}" alt="${test.title} trang ${this.currentPage}" class="${widthStyle} h-auto rounded-lg shadow-md bg-white" ${inlineStyle}>`;
        stage.scrollTop = 0;

        document.getElementById('ets-prev-page')?.addEventListener('click', () => this.setPage(this.currentPage - 1));
        document.getElementById('ets-next-page')?.addEventListener('click', () => this.setPage(this.currentPage + 1));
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
                    <button data-q="${q}" data-letter="${letter}" class="omr-bubble w-9 h-9 rounded-full border text-xs font-bold flex items-center justify-center ${cls}">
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
                <div class="flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-2 rounded-xl border border-slate-100 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-850/70">
                    <button data-q-jump="${q}" class="w-8 sm:w-10 text-left text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:text-blue-600 shrink-0" title="Mở trang chứa câu ${q}">
                        ${q}
                    </button>
                    <div class="flex items-center gap-1.5 sm:gap-2">${bubbles}</div>
                    <div class="w-11 sm:w-12 text-right shrink-0">${statusBadge}</div>
                </div>
            `);
        }

        listEl.innerHTML = rows.length > 0
            ? rows.join('')
            : '<div class="py-10 text-center text-xs text-slate-400">Không có câu nào khớp bộ lọc hiện tại.</div>';

        listEl.querySelectorAll('[data-q]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.selectAnswer(btn.dataset.q, btn.dataset.letter);
            });
        });

        listEl.querySelectorAll('[data-q-jump]').forEach(btn => {
            btn.addEventListener('click', () => {
                const qNum = parseInt(btn.dataset.qJump, 10);
                this.quickQ = qNum;
                const targetPage = estimateRcPage(qNum);
                if (isMobileViewport() && this.mobileTab !== 'doc') {
                    this.currentPage = targetPage;
                    prog.lastPage = targetPage;
                    this.saveStore(this.store);
                    this.mobileTab = 'doc';
                    this.render();
                } else {
                    this.setPage(targetPage);
                    this.renderQuickFillOnly();
                }
            });
        });
    }
}
