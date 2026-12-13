const LETTERS = ['A', 'B', 'C', 'D'];

export function updateAudioControlsUI(audioPlayer, currentQuestion) {
    const icon = document.getElementById('audio-play-icon');
    const mobIcon = document.getElementById('mob-audio-icon');
    const wave = document.getElementById('audio-wave');
    const lineInd = document.getElementById('audio-line-indicator');

    if (icon) icon.className = audioPlayer.isPlaying ? 'fa-solid fa-pause text-sm' : 'fa-solid fa-play text-sm';
    if (mobIcon) mobIcon.className = audioPlayer.isPlaying ? 'fa-solid fa-pause text-sm' : 'fa-solid fa-volume-high text-sm';
    if (wave && currentQuestion?.transcript) {
        if (audioPlayer.isPlaying) {
            wave.classList.remove('hidden');
            if (lineInd) lineInd.textContent = `${audioPlayer.currentLineIndex + 1}/${currentQuestion.transcript.length}`;
        } else {
            wave.classList.add('hidden');
        }
    }
    renderAudioSegments(audioPlayer, currentQuestion);
}

export function renderAudioSegments(audioPlayer, currentQuestion) {
    const bar = document.getElementById('audio-segment-bar');
    if (!bar || !currentQuestion?.transcript) return;
    bar.innerHTML = currentQuestion.transcript.map((line, idx) => {
        const active = idx === audioPlayer.currentLineIndex;
        return `<button data-audio-line="${idx}" title="${line.speaker}" class="h-2 flex-1 rounded-full transition-all ${active ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-700 hover:bg-blue-400'}"></button>`;
    }).join('');
}

export function renderPracticeQuestionCard({
    state,
    baseData,
    audioPlayer,
    onSelectOption,
    onNavigate,
    onConfirmSubmit,
    onResetToFirst
}) {
    const total = state.filteredQuestions.length;
    if (total === 0) return;

    const q = state.filteredQuestions[state.currentIndex];
    const selectedIdx = state.userAnswers[q.id];
    const isAnswered = selectedIdx !== undefined;
    const showFeedback = (state.mode === 'practice' && isAnswered) || (state.mode === 'test' && state.testSubmitted);

    document.getElementById('hdr-q-counter').textContent = `${state.currentIndex + 1}/${total}`;
    const mobCounter = document.getElementById('mob-q-counter');
    if (mobCounter) mobCounter.textContent = `${state.currentIndex + 1} / ${total}`;
    document.getElementById('q-index-label').textContent = `Câu ${state.currentIndex + 1}/${total} • Part ${q.part}`;
    document.getElementById('current-topic-label').textContent = baseData.TOPIC_NAMES[q.topic] || `Part ${q.part}`;
    document.getElementById('card-progress-bar').style.width = `${((state.currentIndex + 1) / total) * 100}%`;

    const flagBtn = document.getElementById('btn-flag');
    const isFlagged = state.flaggedIds.has(String(q.id));
    flagBtn.innerHTML = isFlagged
        ? '<i class="fa-solid fa-flag text-amber-500"></i> <span class="text-amber-600 dark:text-amber-400">Đã đánh dấu</span>'
        : '<i class="fa-regular fa-flag"></i> <span>Đánh dấu</span>';

    renderListeningSection({ state, q, showFeedback, baseData, audioPlayer });
    renderPromptAndOptions({ q, selectedIdx, showFeedback, onSelectOption });
    renderAnalysisSection({ q, selectedIdx, showFeedback, baseData });
    updateCardNavigationButtons({ state, total, onNavigate, onConfirmSubmit, onResetToFirst });
}

function renderListeningSection({ state, q, showFeedback, baseData, audioPlayer }) {
    const isListening = q.part >= 1 && q.part <= 4;
    const audioBox = document.getElementById('listening-audio-box');
    const mobAudioBtn = document.getElementById('mob-btn-audio');
    const photoStage = document.getElementById('part1-photo-stage');
    const graphicBox = document.getElementById('listening-graphic-box');
    const transcriptBox = document.getElementById('listening-transcript-box');

    if (!isListening) {
        audioBox.classList.add('hidden');
        if (mobAudioBtn) {
            mobAudioBtn.classList.add('hidden');
            mobAudioBtn.classList.remove('flex');
        }
        photoStage.classList.add('hidden');
        graphicBox.classList.add('hidden');
        transcriptBox.classList.add('hidden');
        return;
    }

    audioBox.classList.remove('hidden');
    if (mobAudioBtn) {
        mobAudioBtn.classList.remove('hidden');
        mobAudioBtn.classList.add('flex');
    }

    const titleEl = document.getElementById('audio-title');
    if (titleEl) titleEl.textContent = `Audio • Part ${q.part}`;
    updateAudioControlsUI(audioPlayer, q);

    if (q.part === 1 && q.scene && baseData.PART1_SCENES[q.scene]) {
        photoStage.innerHTML = baseData.PART1_SCENES[q.scene];
        photoStage.classList.remove('hidden');
    } else {
        photoStage.classList.add('hidden');
    }

    if (q.graphicHtml) {
        graphicBox.innerHTML = q.graphicHtml;
        graphicBox.classList.remove('hidden');
    } else {
        graphicBox.classList.add('hidden');
    }

    const showScript = showFeedback || state.revealedScripts.has(q.id);
    document.getElementById('script-toggle-label').textContent = showScript ? 'Ẩn lời thoại' : 'Lời thoại';

    if (showScript && q.transcript) {
        transcriptBox.innerHTML = q.transcript.map((line, lIdx) => `
            <div data-play-line="${lIdx}" title="Nghe lại câu này" class="cursor-pointer p-2.5 rounded-xl hover:bg-blue-100/60 dark:hover:bg-blue-900/30 transition-colors">
                <div class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <span class="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">${line.speaker}</span>
                    <span>${line.en}</span>
                </div>
                <div class="text-xs text-slate-600 dark:text-slate-300 mt-1 pl-7">${line.vi}</div>
            </div>
        `).join('');
        transcriptBox.classList.remove('hidden');
    } else {
        transcriptBox.classList.add('hidden');
    }
}

function renderPromptAndOptions({ q, selectedIdx, showFeedback, onSelectOption }) {
    const promptWrap = document.getElementById('question-prompt-wrapper');
    const sentenceEl = document.getElementById('q-sentence');
    const transEl = document.getElementById('q-translation-inline');
    const isMinimalLetterMode = q.part === 1 || q.part === 2;

    if (isMinimalLetterMode) {
        sentenceEl.classList.add('hidden');
        if (showFeedback && q.translation) {
            promptWrap.classList.remove('hidden');
            transEl.innerHTML = `<i class="fa-solid fa-language text-blue-500 mr-1.5"></i> ${q.translation}`;
            transEl.classList.remove('hidden', 'mt-3', 'pt-3', 'border-t', 'border-dashed');
        } else {
            promptWrap.classList.add('hidden');
            transEl.classList.add('hidden');
        }
    } else {
        promptWrap.classList.remove('hidden');
        sentenceEl.classList.remove('hidden');
        transEl.classList.add('mt-3', 'pt-3', 'border-t', 'border-dashed');

        if (q.part === 5) {
            if (showFeedback) {
                const filled = `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-300/70 dark:border-emerald-800">${q.options[q.correct]}</span>`;
                sentenceEl.innerHTML = q.sentence.replace('_______', filled);
            } else {
                sentenceEl.innerHTML = q.sentence.replace('_______', '<span class="inline-block min-w-[96px] border-b-2 border-blue-500 text-center text-blue-600 dark:text-blue-400 font-bold px-2">_______</span>');
            }
        } else {
            sentenceEl.textContent = q.prompt;
        }

        if (showFeedback && q.translation) {
            transEl.innerHTML = `<i class="fa-solid fa-language text-blue-500 mr-1.5"></i> ${q.translation}`;
            transEl.classList.remove('hidden');
        } else {
            transEl.classList.add('hidden');
        }
    }

    const optionsContainer = document.getElementById('q-options');

    if (isMinimalLetterMode) {
        optionsContainer.className = q.options.length === 3
            ? 'grid grid-cols-3 gap-3 max-w-md mx-auto'
            : 'grid grid-cols-4 gap-2.5 sm:gap-3.5 max-w-lg mx-auto';

        optionsContainer.innerHTML = q.options.map((_, idx) => {
            const isSelected = selectedIdx === idx;
            const isCorrectOpt = idx === q.correct;

            let btnClasses = 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30';
            if (showFeedback) {
                if (isCorrectOpt) {
                    btnClasses = 'border-emerald-600 bg-emerald-600 text-white shadow-sm';
                } else if (isSelected) {
                    btnClasses = 'border-rose-600 bg-rose-600 text-white shadow-sm';
                } else {
                    btnClasses = 'border-slate-200/70 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 opacity-70';
                }
            } else if (isSelected) {
                btnClasses = 'border-blue-600 bg-blue-600 text-white shadow-sm';
            }

            return `
                <button data-option-idx="${idx}" aria-label="Đáp án ${LETTERS[idx]}" class="h-12 sm:h-14 rounded-2xl border-2 font-extrabold text-base sm:text-lg transition-all flex items-center justify-center ${btnClasses}">
                    ${LETTERS[idx]}
                </button>
            `;
        }).join('');
    } else {
        optionsContainer.className = 'grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5 items-stretch';
        optionsContainer.innerHTML = q.options.map((optText, idx) => {
            const isSelected = selectedIdx === idx;
            const isCorrectOpt = idx === q.correct;

            let cardClasses = 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-600';
            let badgeClasses = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
            let statusIcon = '';

            if (showFeedback) {
                if (isCorrectOpt) {
                    cardClasses = 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500/40';
                    badgeClasses = 'bg-emerald-600 text-white';
                    statusIcon = '<i class="fa-solid fa-circle-check text-emerald-600 dark:text-emerald-400 text-base shrink-0"></i>';
                } else if (isSelected) {
                    cardClasses = 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/30 ring-1 ring-rose-500/40';
                    badgeClasses = 'bg-rose-600 text-white';
                    statusIcon = '<i class="fa-solid fa-circle-xmark text-rose-600 dark:text-rose-400 text-base shrink-0"></i>';
                } else {
                    cardClasses = 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-900/50 opacity-75';
                }
            } else if (isSelected) {
                cardClasses = 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30 ring-1 ring-blue-500/40';
                badgeClasses = 'bg-blue-600 text-white';
            }

            const rawNote = q.optionNotes?.[idx] || '';
            const cleanNote = rawNote.replace(/^(Đúng|Sai):\s*/i, '');
            const noteHtml = (showFeedback && cleanNote)
                ? `<div class="mt-2 pt-2 border-t ${isCorrectOpt ? 'border-emerald-200/80 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200' : (isSelected ? 'border-rose-200/80 dark:border-rose-800/60 text-rose-900 dark:text-rose-200' : 'border-slate-200/70 dark:border-slate-800 text-slate-600 dark:text-slate-400')} text-xs leading-relaxed">${cleanNote}</div>`
                : '';

            return `
                <button data-option-idx="${idx}" class="w-full text-left p-3.5 sm:p-4 rounded-2xl border transition-all flex flex-col justify-between ${cardClasses}">
                    <div class="flex items-center justify-between gap-3 w-full">
                        <div class="flex items-center gap-3 min-w-0">
                            <span class="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${badgeClasses}">
                                ${LETTERS[idx]}
                            </span>
                            <span class="text-sm sm:text-base font-semibold text-slate-900 dark:text-white leading-snug break-words">
                                ${optText}
                            </span>
                        </div>
                        ${statusIcon}
                    </div>
                    ${noteHtml}
                </button>
            `;
        }).join('');
    }

    optionsContainer.querySelectorAll('[data-option-idx]').forEach(btn => {
        btn.addEventListener('click', () => onSelectOption(parseInt(btn.dataset.optionIdx, 10)));
    });
}

function renderAnalysisSection({ q, selectedIdx, showFeedback, baseData }) {
    const analysisPanel = document.getElementById('analysis-panel');
    const diagnosisCard = document.getElementById('diagnosis-card');
    const parallelGrammarBox = document.getElementById('parallel-grammar-box');

    if (!showFeedback || (!q.rule && !(q.part <= 2 && q.optionNotes?.length))) {
        analysisPanel.classList.add('hidden');
        parallelGrammarBox?.classList.add('hidden');
        return;
    }

    const isCorrect = selectedIdx === q.correct;
    diagnosisCard.className = isCorrect
        ? 'rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 p-3.5 sm:p-4 text-xs sm:text-sm leading-relaxed space-y-2.5'
        : 'rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 p-3.5 sm:p-4 text-xs sm:text-sm leading-relaxed space-y-2.5';

    const minimalNotesHtml = ((q.part === 1 || q.part === 2) && Array.isArray(q.optionNotes))
        ? `<div class="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
            ${q.optionNotes.map((note, idx) => {
                const clean = note.replace(/^(Đúng|Sai):\s*/i, '');
                const badgeCls = idx === q.correct
                    ? 'bg-emerald-600 text-white'
                    : (idx === selectedIdx ? 'bg-rose-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200');
                return `<div class="flex items-start gap-2 text-xs"><span class="w-5 h-5 rounded-md font-bold flex items-center justify-center shrink-0 ${badgeCls}">${LETTERS[idx]}</span><span>${clean}</span></div>`;
            }).join('')}
        </div>`
        : '';

    diagnosisCard.innerHTML = `
        ${q.rule ? `<div class="flex items-start gap-2"><i class="fa-solid fa-lightbulb mt-0.5 text-amber-500 shrink-0"></i><div>${q.rule}</div></div>` : ''}
        ${minimalNotesHtml}
    `;

    const guide = q.part === 5 ? baseData.GRAMMAR_GUIDES?.[q.topic] : null;
    if (guide && parallelGrammarBox) {
        parallelGrammarBox.innerHTML = `
            <details class="group">
                <summary class="cursor-pointer list-none flex items-center justify-between gap-2 text-blue-700 dark:text-blue-400 font-bold text-xs sm:text-sm select-none">
                    <span class="flex items-center gap-2">
                        <i class="fa-solid fa-book-open"></i>
                        <span>${guide.title}</span>
                    </span>
                    <i class="fa-solid fa-chevron-down text-xs transition-transform group-open:rotate-180"></i>
                </summary>
                <div class="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div class="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        <strong>Nhận diện:</strong> ${guide.howToSpot}
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        ${guide.cases.map(c => `
                            <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                                <div class="text-xs font-bold text-slate-900 dark:text-white">${c.label}</div>
                                <div class="text-[11px] sm:text-xs font-mono bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-700 text-blue-700 dark:text-blue-300 leading-snug">${c.formula}</div>
                                <div class="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-relaxed">${c.example}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </details>
        `;
        parallelGrammarBox.classList.remove('hidden');
    } else if (parallelGrammarBox) {
        parallelGrammarBox.classList.add('hidden');
    }

    analysisPanel.classList.remove('hidden');
}

function updateCardNavigationButtons({ state, total, onNavigate, onConfirmSubmit, onResetToFirst }) {
    document.getElementById('btn-prev').disabled = state.currentIndex === 0;
    const mobPrev = document.getElementById('mob-btn-prev');
    if (mobPrev) mobPrev.disabled = state.currentIndex === 0;

    const nextBtn = document.getElementById('btn-next');
    const mobNext = document.getElementById('mob-btn-next');

    if (state.currentIndex === total - 1) {
        if (state.mode === 'test' && !state.testSubmitted) {
            nextBtn.innerHTML = '<span>Nộp bài</span> <i class="fa-solid fa-paper-plane"></i>';
            nextBtn.onclick = onConfirmSubmit;
            if (mobNext) {
                mobNext.innerHTML = '<span>Nộp bài</span> <i class="fa-solid fa-paper-plane"></i>';
                mobNext.onclick = onConfirmSubmit;
            }
        } else {
            nextBtn.innerHTML = '<span>Về câu đầu</span> <i class="fa-solid fa-rotate-left"></i>';
            nextBtn.onclick = onResetToFirst;
            if (mobNext) {
                mobNext.innerHTML = '<span>Câu đầu</span> <i class="fa-solid fa-rotate-left"></i>';
                mobNext.onclick = onResetToFirst;
            }
        }
    } else {
        nextBtn.innerHTML = '<span>Câu tiếp</span> <i class="fa-solid fa-arrow-right"></i>';
        nextBtn.onclick = () => onNavigate(1);
        if (mobNext) {
            mobNext.innerHTML = '<span>Câu tiếp</span> <i class="fa-solid fa-arrow-right"></i>';
            mobNext.onclick = () => onNavigate(1);
        }
    }
}

export function renderReadingJsonSplit({ group, store, onSelectGroupOption }) {
    const container = document.getElementById('reading-json-split-container');
    if (!container || !group) return;

    const passagesHtml = group.passages.map((p) => `
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-2.5 shadow-2xs">
            <div class="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">${p.label}</div>
            <pre class="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed">${escapeHtml(p.content)}</pre>
        </div>
    `).join('');

    const questionsHtml = group.questions.map((q) => {
        const saved = store.history[q.id];
        const selectedIdx = saved?.selected;
        const isAnswered = selectedIdx !== undefined;

        const optsHtml = q.options.map((opt, idx) => {
            const isSelected = selectedIdx === idx;
            const isCorrect = idx === q.correct;
            let cls = 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400';
            if (isAnswered) {
                if (isCorrect) cls = 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30';
                else if (isSelected) cls = 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/30';
                else cls = 'border-slate-200/70 dark:border-slate-800/70 opacity-75';
            }
            const note = isAnswered && q.optionNotes?.[idx]
                ? `<div class="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">${q.optionNotes[idx].replace(/^(Đúng|Sai):\s*/i, '')}</div>`
                : '';

            return `
                <button data-rq-id="${q.id}" data-rq-idx="${idx}" class="w-full text-left p-3 rounded-xl border text-xs sm:text-sm transition-colors ${cls}">
                    <div class="flex items-start gap-2.5">
                        <span class="w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 font-bold text-[11px] flex items-center justify-center shrink-0">${LETTERS[idx]}</span>
                        <span class="font-medium text-slate-900 dark:text-white">${escapeHtml(opt)}</span>
                    </div>
                    ${note}
                </button>
            `;
        }).join('');

        const ruleHtml = isAnswered && q.rule
            ? `<div class="mt-2 p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200">${q.rule}</div>`
            : '';

        return `
            <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <div class="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">Câu ${q.number}. ${escapeHtml(q.prompt)}</div>
                <div class="space-y-2">${optsHtml}</div>
                ${ruleHtml}
            </div>
        `;
    }).join('');

    container.innerHTML = `
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div class="text-sm font-bold text-slate-900 dark:text-white">Part ${group.part} • ${escapeHtml(group.title)}</div>
            <button id="btn-jump-ets-rc" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors">
                Mở 10 đề ETS Đọc <i class="fa-solid fa-arrow-right ml-1"></i>
            </button>
        </div>
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div class="lg:col-span-7 space-y-3 lg:sticky lg:top-20">${passagesHtml}</div>
            <div class="lg:col-span-5 space-y-3">${questionsHtml}</div>
        </div>
    `;

    container.querySelectorAll('[data-rq-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            onSelectGroupOption(parseInt(btn.dataset.rqId, 10), parseInt(btn.dataset.rqIdx, 10));
        });
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
