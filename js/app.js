import {
    loadStore,
    saveStore,
    exportProgressJson,
    parseImportedProgress,
    getSavedTheme,
    setSavedTheme
} from './storage.js?v=20261213e';
import { AudioPlayer } from './audio-player.js?v=20261213e';
import {
    renderPracticeQuestionCard,
    renderReadingJsonSplit,
    updateAudioControlsUI
} from './renderer-practice.js?v=20261213e';
import { EtsRcController } from './renderer-ets-rc.js?v=20261213e';
import { EtsLcController } from './renderer-ets-lc.js?v=20261213e';
import { EtsFullController } from './renderer-ets-full.js?v=20261213e';

let store = loadStore();
let manifest = null;
let baseData = null;
let allPracticeQuestions = [];

function shuffleQuestionOptions(q) {
    if (!q || !Array.isArray(q.options) || q.options.length < 2) return q;
    // Keep A/B/C/D fixed for Part 1 & Part 2 so options match the spoken audio order.
    if (q.part === 1 || q.part === 2 || /^Phương án \([A-D]\)$/i.test(q.options[0])) {
        return q;
    }
    const order = q.options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    return {
        ...q,
        options: order.map(idx => q.options[idx]),
        optionNotes: Array.isArray(q.optionNotes) ? order.map(idx => q.optionNotes[idx]) : q.optionNotes,
        correct: order.indexOf(q.correct)
    };
}

function randomizePracticeBank(raw) {
    return {
        ...raw,
        LISTENING_BANK: raw.LISTENING_BANK.map(shuffleQuestionOptions),
        PART5_BANK: raw.PART5_BANK.map(shuffleQuestionOptions),
        READING_GROUPS: (raw.READING_GROUPS || []).map(group => ({
            ...group,
            questions: group.questions.map(shuffleQuestionOptions)
        }))
    };
}

const state = {
    mode: 'practice', // 'practice' | 'ets-rc' | 'test'
    currentPart: 1,   // 1..7
    filteredQuestions: [],
    currentIndex: 0,
    userAnswers: {},
    flaggedIds: new Set(store.flagged || []),
    revealedScripts: new Set(),
    testTimerInterval: null,
    testSecondsLeft: 900,
    testStartTime: null,
    testSubmitted: false
};

const audioPlayer = new AudioPlayer({
    onStateChange: () => {
        const q = state.filteredQuestions[state.currentIndex];
        updateAudioControlsUI(audioPlayer, q);
        bindAudioSegmentClicks();
    }
});

const etsRc = new EtsRcController({
    store,
    saveStore: (s) => { saveStore(s); updateHeaderStats(); },
    onOpenConfirm: openConfirmModal
});

const etsLc = new EtsLcController({
    store,
    saveStore: (s) => { saveStore(s); updateHeaderStats(); },
    onOpenConfirm: openConfirmModal
});

const etsFull = new EtsFullController({
    store,
    saveStore,
    onOpenConfirm: openConfirmModal,
    onProgressChange: () => updateHeaderStats()
});

function bindAudioSegmentClicks() {
    document.querySelectorAll('[data-audio-line]').forEach(btn => {
        btn.addEventListener('click', () => {
            audioPlayer.playSingleLine(parseInt(btn.dataset.audioLine, 10));
        });
    });
    document.querySelectorAll('[data-play-line]').forEach(div => {
        div.addEventListener('click', () => {
            audioPlayer.playSingleLine(parseInt(div.dataset.playLine, 10));
        });
    });
}

function initTheme() {
    const isDark = getSavedTheme();
    document.documentElement.classList.toggle('dark', isDark);
    updateThemeIcon(isDark);
}

function toggleTheme() {
    const isDark = document.documentElement.classList.toggle('dark');
    setSavedTheme(isDark);
    updateThemeIcon(isDark);
}

function updateThemeIcon(isDark) {
    const icon = document.getElementById('theme-icon');
    if (icon) icon.className = isDark ? 'fa-solid fa-sun text-sm text-amber-400' : 'fa-solid fa-moon text-sm';
}

function updateHeaderStats() {
    const baseIds = new Set(allPracticeQuestions.map(q => String(q.id)));
    const readingGroupQuestions = (baseData?.READING_GROUPS || []).flatMap(g => g.questions);
    readingGroupQuestions.forEach(q => baseIds.add(String(q.id)));

    const entries = Object.entries(store.history).filter(([id]) => baseIds.has(String(id)));
    const doneCount = entries.length;
    const correctCount = entries.filter(([, e]) => e.correct).length;
    const acc = doneCount > 0 ? Math.round((correctCount / doneCount) * 100) : 0;

    document.getElementById('hdr-done').textContent = `${doneCount}/${baseIds.size}`;
    document.getElementById('hdr-acc').textContent = `${acc}%`;

    const lcDone = Object.values(store.etsLc || {}).filter(p => p?.submitted).length;
    const rcDone = Object.values(store.etsRc || {}).filter(p => p?.submitted).length;
    const fullDone = Object.values(store.etsFull || {}).filter(p => p?.submitted).length;
    const etsEl = document.getElementById('hdr-ets-done');
    if (etsEl) etsEl.textContent = `${lcDone + rcDone}/20`;
    const fullEl = document.getElementById('hdr-full-done');
    if (fullEl) fullEl.textContent = `${fullDone}/10`;
    updateWrongCountOptions();
}

function updateWrongCountOptions() {
    if (!baseData) return;
    const wrongPart5 = baseData.PART5_BANK.filter(q => store.history[q.id] && !store.history[q.id].correct).length;
    const wrongListening = baseData.LISTENING_BANK.filter(
        q => q.part === state.currentPart && store.history[q.id] && !store.history[q.id].correct
    ).length;
    const opt5 = document.getElementById('opt-wrong-count');
    const optL = document.getElementById('opt-listening-wrong');
    if (opt5) opt5.textContent = `Ôn lại câu làm sai (${wrongPart5})`;
    if (optL) optL.textContent = `Ôn lại câu nghe làm sai (${wrongListening})`;
}

function updatePartPillStyles() {
    for (let p = 1; p <= 7; p++) {
        const btn = document.getElementById(`part-btn-${p}`);
        if (!btn) continue;
        btn.className = p === state.currentPart
            ? 'part-pill snap-start px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 bg-blue-600 text-white shadow-xs'
            : 'part-pill snap-start px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700';
    }
}

function updateSubFilterVisibility() {
    const isPart5 = state.currentPart === 5;
    const isListening = state.currentPart >= 1 && state.currentPart <= 4;

    document.getElementById('select-dataset').classList.toggle('hidden', !isPart5);
    document.getElementById('select-topic').classList.toggle('hidden', !isPart5);
    document.getElementById('select-listening-filter').classList.toggle('hidden', !isListening);

    const speedCtrl = document.getElementById('audio-speed-control');
    if (isListening) {
        speedCtrl.classList.remove('hidden');
        speedCtrl.classList.add('flex');
    } else {
        speedCtrl.classList.add('hidden');
        speedCtrl.classList.remove('flex');
    }
}

function selectPart(partNum) {
    audioPlayer.stop();
    state.currentPart = partNum;
    updatePartPillStyles();
    updateSubFilterVisibility();
    applyFilters();
}

function applyFilters() {
    if (!baseData) return;
    audioPlayer.stop();
    updateWrongCountOptions();

    const workspaceEl = document.getElementById('workspace-container');
    const readingSplitEl = document.getElementById('reading-json-split-container');
    const mobBar = document.getElementById('mobile-bottom-bar');

    if (state.mode === 'practice' && (state.currentPart === 6 || state.currentPart === 7)) {
        workspaceEl.classList.add('hidden');
        readingSplitEl.classList.remove('hidden');
        mobBar.classList.add('hidden');
        const group = (baseData.READING_GROUPS || []).find(g => g.part === state.currentPart);
        document.getElementById('current-topic-label').textContent = baseData.TOPIC_NAMES[`part${state.currentPart}`] || `Part ${state.currentPart}`;
        renderReadingJsonSplit({
            group,
            store,
            onSelectGroupOption: (qId, idx) => {
                const qObj = group.questions.find(item => item.id === qId);
                if (!qObj) return;
                store.history[qId] = { selected: idx, correct: idx === qObj.correct };
                saveStore(store);
                updateHeaderStats();
                applyFilters();
            }
        });
        document.getElementById('btn-jump-ets-rc')?.addEventListener('click', () => switchMode('ets-rc'));
        return;
    }

    readingSplitEl.classList.add('hidden');
    workspaceEl.classList.remove('hidden');
    mobBar.classList.remove('hidden');

    if (state.currentPart === 5) {
        const dataset = document.getElementById('select-dataset').value;
        const topic = document.getElementById('select-topic').value;
        state.filteredQuestions = baseData.PART5_BANK.filter(q => {
            if (dataset === 'set_1' && q.set !== 1) return false;
            if (dataset === 'set_2' && q.set !== 2) return false;
            if (dataset === 'set_3' && q.set !== 3) return false;
            if (dataset === 'wrong') {
                const rec = store.history[q.id];
                if (!rec || rec.correct) return false;
            }
            if (topic !== 'all' && q.topic !== topic) return false;
            return true;
        });
    } else {
        const lFilter = document.getElementById('select-listening-filter').value;
        state.filteredQuestions = baseData.LISTENING_BANK.filter(q => {
            if (q.part !== state.currentPart) return false;
            if (lFilter === 'wrong') {
                const rec = store.history[q.id];
                if (!rec || rec.correct) return false;
            }
            return true;
        });
    }

    if (state.filteredQuestions.length === 0) {
        state.filteredQuestions = allPracticeQuestions.filter(q => q.part === state.currentPart);
    }

    state.currentIndex = 0;
    renderCurrentCard();
}

function renderCurrentCard() {
    const q = state.filteredQuestions[state.currentIndex];
    audioPlayer.setQuestion(q);
    renderPracticeQuestionCard({
        state,
        baseData,
        audioPlayer,
        onSelectOption: selectOption,
        onNavigate: navigate,
        onConfirmSubmit: confirmSubmitTest,
        onResetToFirst: () => {
            audioPlayer.stop();
            state.currentIndex = 0;
            renderCurrentCard();
        }
    });
    bindAudioSegmentClicks();
    renderPaletteGrid();
}

function selectOption(idx) {
    const q = state.filteredQuestions[state.currentIndex];
    if (!q) return;
    if (state.mode === 'test' && state.testSubmitted) return;

    state.userAnswers[q.id] = idx;
    if (state.mode === 'practice') {
        store.history[q.id] = { selected: idx, correct: idx === q.correct };
        saveStore(store);
        updateHeaderStats();
    }
    renderCurrentCard();
}

function navigate(delta) {
    const nextIdx = state.currentIndex + delta;
    if (nextIdx >= 0 && nextIdx < state.filteredQuestions.length) {
        audioPlayer.stop();
        state.currentIndex = nextIdx;
        renderCurrentCard();
    }
}

function toggleFlag() {
    const q = state.filteredQuestions[state.currentIndex];
    if (!q) return;
    const key = String(q.id);
    if (state.flaggedIds.has(key)) state.flaggedIds.delete(key);
    else state.flaggedIds.add(key);

    store.flagged = Array.from(state.flaggedIds);
    saveStore(store);
    renderCurrentCard();
}

function switchMode(newMode) {
    audioPlayer.stop();
    if (state.testTimerInterval) {
        clearInterval(state.testTimerInterval);
        state.testTimerInterval = null;
    }
    if (newMode !== 'ets-rc') etsRc.stopTimer();
    if (newMode !== 'ets-lc') etsLc.stopAllAudioAndTimers();
    if (newMode !== 'ets-full') etsFull.stopAllAudioAndTimers();

    state.mode = newMode;
    state.testSubmitted = false;
    document.getElementById('btn-mobile-filters')?.classList.toggle('hidden', newMode !== 'practice');
    document.getElementById('btn-palette-desktop')?.classList.toggle('!hidden', newMode.startsWith('ets-'));

    const tabs = {
        practice: document.getElementById('tab-practice'),
        'ets-lc': document.getElementById('tab-ets-lc'),
        'ets-rc': document.getElementById('tab-ets-rc'),
        'ets-full': document.getElementById('tab-ets-full'),
        test: document.getElementById('tab-test')
    };

    Object.entries(tabs).forEach(([key, el]) => {
        if (!el) return;
        const active = key === newMode;
        el.className = active
            ? 'justify-center px-1 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-sm font-semibold transition-all bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm flex items-center gap-1'
            : 'justify-center px-1 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-sm font-semibold transition-all text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1';
    });

    const subBarShell = document.getElementById('practice-subbar-shell');
    const filterBar = document.getElementById('practice-filter-bar');
    const testBar = document.getElementById('test-status-bar');
    const metaRight = document.getElementById('practice-meta-right');
    const workspace = document.getElementById('workspace-container');
    const readingSplit = document.getElementById('reading-json-split-container');
    const etsRcContainer = document.getElementById('ets-rc-container');
    const etsLcContainer = document.getElementById('ets-lc-container');
    const etsFullContainer = document.getElementById('ets-full-container');
    const resultView = document.getElementById('result-container');
    const mobBar = document.getElementById('mobile-bottom-bar');

    resultView.classList.add('hidden');

    if (newMode === 'ets-rc' || newMode === 'ets-lc' || newMode === 'ets-full') {
        subBarShell.classList.add('hidden');
        workspace.classList.add('hidden');
        readingSplit.classList.add('hidden');
        mobBar.classList.add('hidden');
        etsRcContainer.classList.toggle('hidden', newMode !== 'ets-rc');
        etsLcContainer.classList.toggle('hidden', newMode !== 'ets-lc');
        etsFullContainer.classList.toggle('hidden', newMode !== 'ets-full');
        if (newMode === 'ets-rc') etsRc.loadTest(etsRc.activeTestId);
        else if (newMode === 'ets-lc') etsLc.loadTest(etsLc.activeTestId);
        else etsFull.loadTest(etsFull.activeTestNum);
        return;
    }

    subBarShell.classList.remove('hidden');
    etsRcContainer.classList.add('hidden');
    etsLcContainer.classList.add('hidden');
    etsFullContainer.classList.add('hidden');

    if (newMode === 'practice') {
        document.getElementById('part-tabs-row').classList.remove('hidden');
        filterBar.classList.remove('hidden');
        testBar.classList.add('hidden');
        metaRight.classList.remove('hidden');
        applyFilters();
    } else {
        document.getElementById('part-tabs-row').classList.add('hidden');
        const wrapper = document.getElementById('sub-filter-wrapper');
        wrapper.classList.remove('hidden');
        wrapper.classList.add('flex');
        filterBar.classList.add('hidden');
        testBar.classList.remove('hidden');
        metaRight.classList.add('hidden');
        startSelectedTestSet();
    }
}

function startSelectedTestSet() {
    audioPlayer.stop();
    if (state.testTimerInterval) clearInterval(state.testTimerInterval);
    state.userAnswers = {};
    state.testSubmitted = false;

    const setVal = document.getElementById('select-test-set').value;
    if (setVal === 'mini_mix') {
        const p1 = baseData.LISTENING_BANK.filter(q => q.part === 1).slice(0, 3);
        const p2 = baseData.LISTENING_BANK.filter(q => q.part === 2).slice(0, 6);
        const p3 = baseData.LISTENING_BANK.filter(q => q.part === 3).slice(0, 3).map(shuffleQuestionOptions);
        const p4 = baseData.LISTENING_BANK.filter(q => q.part === 4).slice(0, 3).map(shuffleQuestionOptions);
        const p5 = [...baseData.PART5_BANK].sort(() => Math.random() - 0.5).slice(0, 10).map(shuffleQuestionOptions);
        state.filteredQuestions = [...p1, ...p2, ...p3, ...p4, ...p5];
    } else if (setVal === 'random') {
        state.filteredQuestions = [...baseData.PART5_BANK].sort(() => Math.random() - 0.5).slice(0, 30).map(shuffleQuestionOptions);
    } else {
        const setNum = parseInt(setVal, 10);
        state.filteredQuestions = baseData.PART5_BANK.filter(q => q.set === setNum).map(shuffleQuestionOptions);
    }

    state.currentIndex = 0;
    state.testSecondsLeft = 900;
    state.testStartTime = Date.now();
    updateTimerDisplay();

    state.testTimerInterval = setInterval(() => {
        state.testSecondsLeft--;
        updateTimerDisplay();
        if (state.testSecondsLeft <= 0) {
            clearInterval(state.testTimerInterval);
            submitTestNow();
        }
    }, 1000);

    document.getElementById('workspace-container').classList.remove('hidden');
    document.getElementById('reading-json-split-container').classList.add('hidden');
    document.getElementById('result-container').classList.add('hidden');
    document.getElementById('mobile-bottom-bar').classList.remove('hidden');
    renderCurrentCard();
}

function updateTimerDisplay() {
    const mins = Math.floor(Math.max(0, state.testSecondsLeft) / 60);
    const secs = Math.max(0, state.testSecondsLeft) % 60;
    const el = document.getElementById('test-timer');
    if (el) el.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function confirmSubmitTest() {
    const answered = state.filteredQuestions.filter(q => state.userAnswers[q.id] !== undefined).length;
    openConfirmModal(
        'Nộp bài thi thử?',
        `Bạn đã trả lời ${answered}/${state.filteredQuestions.length} câu hỏi. Bạn có chắc muốn nộp bài ngay?`,
        submitTestNow
    );
}

function submitTestNow() {
    audioPlayer.stop();
    if (state.testTimerInterval) {
        clearInterval(state.testTimerInterval);
        state.testTimerInterval = null;
    }
    state.testSubmitted = true;

    const total = state.filteredQuestions.length;
    let correctCount = 0;
    const topicMap = {};

    state.filteredQuestions.forEach(q => {
        const chosen = state.userAnswers[q.id];
        const isRight = chosen === q.correct;
        if (isRight) correctCount++;
        if (chosen !== undefined) store.history[q.id] = { selected: chosen, correct: isRight };

        const tName = baseData.TOPIC_NAMES[q.topic] || q.topic;
        if (!topicMap[tName]) topicMap[tName] = { total: 0, correct: 0 };
        topicMap[tName].total++;
        if (isRight) topicMap[tName].correct++;
    });

    saveStore(store);
    updateHeaderStats();

    const elapsedSecs = Math.min(900, Math.round((Date.now() - state.testStartTime) / 1000));
    document.getElementById('res-score').textContent = `${correctCount}/${total}`;
    document.getElementById('res-accuracy').textContent = `${Math.round((correctCount / total) * 100)}%`;
    document.getElementById('res-time').textContent = `${String(Math.floor(elapsedSecs / 60)).padStart(2, '0')}:${String(elapsedSecs % 60).padStart(2, '0')}`;

    document.getElementById('res-topic-breakdown').innerHTML = Object.entries(topicMap).map(([name, data]) => {
        const pct = Math.round((data.correct / data.total) * 100);
        return `
            <div class="space-y-1">
                <div class="flex justify-between text-xs font-semibold">
                    <span class="text-slate-700 dark:text-slate-200">${name}</span>
                    <span class="text-slate-500">${data.correct}/${data.total} (${pct}%)</span>
                </div>
                <div class="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div class="h-full bg-blue-600 rounded-full" style="width: ${pct}%"></div>
                </div>
            </div>
        `;
    }).join('');

    document.getElementById('workspace-container').classList.add('hidden');
    document.getElementById('result-container').classList.remove('hidden');
}

function togglePaletteDrawer() {
    const drawer = document.getElementById('palette-drawer');
    drawer.classList.toggle('hidden');
    if (!drawer.classList.contains('hidden')) renderPaletteGrid();
}

function renderPaletteGrid() {
    const grid = document.getElementById('palette-grid');
    if (!grid) return;
    grid.innerHTML = state.filteredQuestions.map((q, idx) => {
        const ans = state.userAnswers[q.id];
        const isCurrent = idx === state.currentIndex;
        const isFlagged = state.flaggedIds.has(String(q.id));
        const showResult = (state.mode === 'practice' && ans !== undefined) || (state.mode === 'test' && state.testSubmitted);

        let btnStyle = 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-transparent';
        if (showResult) {
            btnStyle = ans === q.correct ? 'bg-emerald-500 text-white border-emerald-600' : 'bg-rose-500 text-white border-rose-600';
        } else if (ans !== undefined) {
            btnStyle = 'bg-blue-600 text-white border-blue-700';
        }
        const ringStyle = isCurrent ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900' : '';
        const flagDot = isFlagged ? '<span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white dark:border-slate-900"></span>' : '';

        return `<button data-jump-idx="${idx}" class="relative h-10 rounded-xl border text-xs font-bold transition-all ${btnStyle} ${ringStyle}">${idx + 1}${flagDot}</button>`;
    }).join('');

    grid.querySelectorAll('[data-jump-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
            audioPlayer.stop();
            state.currentIndex = parseInt(btn.dataset.jumpIdx, 10);
            togglePaletteDrawer();
            renderCurrentCard();
        });
    });
}

function openConfirmModal(title, desc, onConfirm) {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-desc').textContent = desc;
    const confirmBtn = document.getElementById('modal-confirm-btn');
    confirmBtn.onclick = () => {
        closeConfirmModal();
        onConfirm();
    };
    const modal = document.getElementById('confirm-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeConfirmModal() {
    const modal = document.getElementById('confirm-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function confirmResetProgress() {
    openConfirmModal(
        'Đặt lại toàn bộ tiến độ?',
        'Lịch sử luyện tập và kết quả các đề ETS Reading sẽ được đặt lại về 0. Bạn có chắc chắn không?',
        () => {
            store.history = {};
            store.etsRc = {};
            store.etsLc = {};
            store.etsFull = {};
            store.flagged = [];
            state.userAnswers = {};
            state.flaggedIds.clear();
            saveStore(store);
            updateHeaderStats();
            if (state.mode === 'ets-rc') etsRc.render();
            else if (state.mode === 'ets-lc') etsLc.render();
            else if (state.mode === 'ets-full') etsFull.render();
            else applyFilters();
        }
    );
}

function bindEvents() {
    document.getElementById('tab-practice')?.addEventListener('click', () => switchMode('practice'));
    document.getElementById('tab-ets-lc')?.addEventListener('click', () => switchMode('ets-lc'));
    document.getElementById('tab-ets-rc')?.addEventListener('click', () => switchMode('ets-rc'));
    document.getElementById('tab-ets-full')?.addEventListener('click', () => switchMode('ets-full'));
    document.getElementById('tab-test')?.addEventListener('click', () => switchMode('test'));
    document.getElementById('btn-theme')?.addEventListener('click', toggleTheme);
    document.getElementById('btn-palette-desktop')?.addEventListener('click', togglePaletteDrawer);
    document.getElementById('btn-palette-mobile')?.addEventListener('click', togglePaletteDrawer);
    document.getElementById('btn-close-palette')?.addEventListener('click', togglePaletteDrawer);
    document.getElementById('palette-backdrop')?.addEventListener('click', togglePaletteDrawer);

    document.getElementById('btn-mobile-filters')?.addEventListener('click', () => {
        const wrapper = document.getElementById('sub-filter-wrapper');
        if (!wrapper) return;
        const isHidden = wrapper.classList.contains('hidden');
        wrapper.classList.toggle('hidden', !isHidden);
        wrapper.classList.toggle('flex', isHidden);
    });

    for (let p = 1; p <= 7; p++) {
        document.getElementById(`part-btn-${p}`)?.addEventListener('click', () => selectPart(p));
    }

    document.getElementById('select-dataset')?.addEventListener('change', applyFilters);
    document.getElementById('select-topic')?.addEventListener('change', applyFilters);
    document.getElementById('select-listening-filter')?.addEventListener('change', applyFilters);
    document.getElementById('select-voice-engine')?.addEventListener('change', (e) => audioPlayer.setVoiceMode(e.target.value));
    document.getElementById('select-test-set')?.addEventListener('change', startSelectedTestSet);

    document.getElementById('btn-play-audio')?.addEventListener('click', () => audioPlayer.toggle());
    document.getElementById('mob-btn-audio')?.addEventListener('click', () => audioPlayer.toggle());
    document.getElementById('btn-audio-prev')?.addEventListener('click', () => audioPlayer.stepLine(-1));
    document.getElementById('btn-audio-next')?.addEventListener('click', () => audioPlayer.stepLine(1));
    document.getElementById('btn-audio-restart')?.addEventListener('click', () => audioPlayer.restart());

    document.getElementById('custom-mp3-input')?.addEventListener('change', (e) => audioPlayer.loadCustomMp3File(e.target.files?.[0]));
    document.getElementById('btn-clear-mp3')?.addEventListener('click', () => audioPlayer.clearCustomMp3());
    document.getElementById('btn-toggle-script')?.addEventListener('click', () => {
        const q = state.filteredQuestions[state.currentIndex];
        if (!q) return;
        if (state.revealedScripts.has(q.id)) state.revealedScripts.delete(q.id);
        else state.revealedScripts.add(q.id);
        renderCurrentCard();
    });

    document.getElementById('btn-flag')?.addEventListener('click', toggleFlag);
    document.getElementById('btn-prev')?.addEventListener('click', () => navigate(-1));
    document.getElementById('mob-btn-prev')?.addEventListener('click', () => navigate(-1));
    document.getElementById('btn-submit-test')?.addEventListener('click', confirmSubmitTest);
    document.getElementById('btn-reset-progress')?.addEventListener('click', confirmResetProgress);
    document.getElementById('btn-review-test')?.addEventListener('click', () => {
        document.getElementById('result-container').classList.add('hidden');
        document.getElementById('workspace-container').classList.remove('hidden');
        state.currentIndex = 0;
        renderCurrentCard();
    });
    document.getElementById('btn-back-practice')?.addEventListener('click', () => switchMode('practice'));

    document.getElementById('modal-backdrop')?.addEventListener('click', closeConfirmModal);
    document.getElementById('btn-modal-cancel')?.addEventListener('click', closeConfirmModal);

    // Export / Import JSON progress backup
    document.getElementById('btn-export-json')?.addEventListener('click', () => exportProgressJson(store));
    document.getElementById('import-json-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const imported = await parseImportedProgress(file);
            store.history = imported.history;
            store.etsRc = imported.etsRc;
            store.etsLc = imported.etsLc;
            store.etsFull = imported.etsFull;
            store.flagged = imported.flagged;
            state.flaggedIds = new Set(store.flagged);
            saveStore(store);
            updateHeaderStats();
            if (state.mode === 'ets-rc') etsRc.render();
            else if (state.mode === 'ets-lc') etsLc.render();
            else if (state.mode === 'ets-full') etsFull.render();
            else applyFilters();
        } catch (err) {
            openConfirmModal('Lỗi nhập dữ liệu', err.message, () => {});
        } finally {
            e.target.value = '';
        }
    });

    document.addEventListener('keydown', (e) => {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
        if (state.mode === 'ets-rc') {
            if (e.key === 'ArrowRight' || e.key === ']') etsRc.setPage(etsRc.currentPage + 1);
            else if (e.key === 'ArrowLeft' || e.key === '[') etsRc.setPage(etsRc.currentPage - 1);
            return;
        }
        if (state.mode === 'ets-lc') {
            if (e.key === 'ArrowRight' || e.key === ']') etsLc.setPage((etsLc.docTab === 'transcript' ? etsLc.currentTranscriptPage : etsLc.currentPage) + 1);
            else if (e.key === 'ArrowLeft' || e.key === '[') etsLc.setPage((etsLc.docTab === 'transcript' ? etsLc.currentTranscriptPage : etsLc.currentPage) - 1);
            return;
        }
        if (state.mode === 'ets-full') {
            const cur = etsFull.getCurrentPage();
            if (e.key === 'ArrowRight' || e.key === ']') etsFull.setPage(cur + 1);
            else if (e.key === 'ArrowLeft' || e.key === '[') etsFull.setPage(cur - 1);
            return;
        }
        const q = state.filteredQuestions[state.currentIndex];
        if (!q || state.currentPart >= 6) return;

        if (e.code === 'Space' && q.part >= 1 && q.part <= 4) {
            e.preventDefault();
            audioPlayer.toggle();
        } else if (e.key === 'ArrowRight') {
            navigate(1);
        } else if (e.key === 'ArrowLeft') {
            navigate(-1);
        } else {
            const keyMap = { '1': 0, a: 0, A: 0, '2': 1, b: 1, B: 1, '3': 2, c: 2, C: 2, '4': 3, d: 3, D: 3 };
            if (keyMap[e.key] !== undefined && keyMap[e.key] < q.options.length) {
                selectOption(keyMap[e.key]);
            }
        }
    });
}

async function bootstrap() {
    initTheme();
    audioPlayer.initVoices();
    bindEvents();

    try {
        const [manifestRes, baseRes] = await Promise.all([
            fetch('data/manifest.json'),
            fetch('data/practice-base.json')
        ]);
        if (!manifestRes.ok || !baseRes.ok) {
            throw new Error('Không thể tải dữ liệu JSON. Hãy mở trang qua HTTP server (ví dụ: python3 -m http.server).');
        }
        manifest = await manifestRes.json();
        baseData = randomizePracticeBank(await baseRes.json());
        allPracticeQuestions = [...baseData.LISTENING_BANK, ...baseData.PART5_BANK];
        etsRc.setManifestTests(manifest.etsRcTests || []);
        etsLc.setManifestTests(manifest.etsLcTests || []);
        etsFull.setManifest({ lcTests: manifest.etsLcTests || [], rcTests: manifest.etsRcTests || [] });

        updatePartPillStyles();
        updateSubFilterVisibility();
        updateHeaderStats();

        const params = new URLSearchParams(window.location.search);
        const initialMode = params.get('mode');
        const initialTest = params.get('test');
        if (initialTest) {
            if (initialMode === 'ets-lc') etsLc.activeTestId = initialTest;
            else if (initialMode === 'ets-full') etsFull.activeTestNum = parseInt(initialTest, 10) || 1;
            else etsRc.activeTestId = initialTest;
        }
        if (initialMode === 'ets-rc' || initialMode === 'ets-lc' || initialMode === 'ets-full' || initialMode === 'test') {
            switchMode(initialMode);
        } else {
            applyFilters();
        }
    } catch (err) {
        const sentenceEl = document.getElementById('q-sentence');
        if (sentenceEl) {
            sentenceEl.innerHTML = `<span class="text-rose-600 text-base">${err.message}</span>`;
        }
        console.error(err);
    }
}

window.addEventListener('DOMContentLoaded', bootstrap);
