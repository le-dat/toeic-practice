/**
 * Hybrid Audio Engine: supports static MP3 URLs, user-uploaded MP3 files,
 * and Web Speech API neural TTS fallback with speaker matching.
 */
export class AudioPlayer {
    constructor({ onStateChange }) {
        this.onStateChange = onStateChange;
        this.isPlaying = false;
        this.currentLineIndex = 0;
        this.playbackToken = 0;
        this.availableVoices = [];
        this.selectedVoiceMode = 'auto_neural';
        this.currentQuestion = null;
        this.customObjectUrl = null;
    }

    initVoices() {
        if (!('speechSynthesis' in window)) return;
        this.populateVoiceSelector();
        window.speechSynthesis.onvoiceschanged = () => this.populateVoiceSelector();
    }

    getVoiceQualityScore(voice) {
        const name = (voice.name || '').toLowerCase();
        const lang = (voice.lang || '').toLowerCase();
        if (!lang.startsWith('en')) return -1;
        let score = 0;
        if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 100;
        if (name.includes('google us english') || name.includes('google uk english')) score += 85;
        if (['aria', 'jenny', 'guy', 'andrew', 'sonia'].some(k => name.includes(k))) score += 50;
        if (['en-us', 'en-gb', 'en-au', 'en-ca'].includes(lang)) score += 20;
        return score;
    }

    populateVoiceSelector() {
        if (!('speechSynthesis' in window)) return;
        const voices = window.speechSynthesis.getVoices();
        this.availableVoices = voices
            .filter(v => (v.lang || '').toLowerCase().startsWith('en'))
            .sort((a, b) => this.getVoiceQualityScore(b) - this.getVoiceQualityScore(a));

        const select = document.getElementById('select-voice-engine');
        if (!select) return;

        const currentVal = select.value || 'auto_neural';
        select.innerHTML = '<option value="auto_neural">Tự động (Neural tự nhiên)</option>';
        this.availableVoices.forEach((v, idx) => {
            const opt = document.createElement('option');
            opt.value = String(idx);
            opt.textContent = `${v.name} (${v.lang})`;
            select.appendChild(opt);
        });
        select.value = currentVal;

        const badge = document.getElementById('voice-quality-badge');
        if (badge && this.availableVoices.length > 0) {
            const topScore = this.getVoiceQualityScore(this.availableVoices[0]);
            badge.textContent = topScore >= 85 ? 'Neural Online chuẩn thi' : 'Giọng đọc tiêu chuẩn';
        }
    }

    setVoiceMode(mode) {
        this.selectedVoiceMode = mode;
        if (this.isPlaying) this.restart();
    }

    setQuestion(question) {
        this.stop();
        this.currentQuestion = question;
        this.currentLineIndex = 0;

        const wrap = document.getElementById('custom-mp3-player-wrap');
        const nameEl = document.getElementById('custom-mp3-name');
        const audioEl = document.getElementById('custom-mp3-audio');
        if (question?.audioUrl && wrap && nameEl && audioEl && !this.customObjectUrl) {
            nameEl.textContent = question.audioLabel || 'Audio đề thi';
            audioEl.src = question.audioUrl;
            wrap.classList.remove('hidden');
        } else if (!this.customObjectUrl && wrap && audioEl) {
            audioEl.pause();
            audioEl.removeAttribute('src');
            wrap.classList.add('hidden');
        }
    }

    pickVoiceForSpeaker(speaker) {
        if (this.availableVoices.length === 0) return null;
        if (this.selectedVoiceMode !== 'auto_neural') {
            const idx = parseInt(this.selectedVoiceMode, 10);
            return this.availableVoices[idx] || this.availableVoices[0];
        }
        const femaleHints = ['aria', 'jenny', 'sonia', 'female', 'zira', 'samantha', 'victoria', 'karen', 'uk english female'];
        const maleHints = ['guy', 'andrew', 'ryan', 'male', 'david', 'daniel', 'mark', 'uk english male'];
        const spk = (speaker || '').toLowerCase();

        if (spk === 'woman') {
            const found = this.availableVoices.find(v => femaleHints.some(h => v.name.toLowerCase().includes(h)));
            if (found) return found;
        } else if (spk === 'man' || spk === 'speaker') {
            const found = this.availableVoices.find(v => maleHints.some(h => v.name.toLowerCase().includes(h)));
            if (found) return found;
        }
        return this.availableVoices[0];
    }

    stop() {
        this.playbackToken++;
        this.isPlaying = false;
        if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
        }
        const customAudio = document.getElementById('custom-mp3-audio');
        if (customAudio && !customAudio.paused) customAudio.pause();
        this.onStateChange?.();
    }

    toggle() {
        const audioEl = document.getElementById('custom-mp3-audio');
        if (audioEl && audioEl.getAttribute('src')) {
            if (audioEl.paused) {
                audioEl.play().catch(() => {});
                this.isPlaying = true;
            } else {
                audioEl.pause();
                this.isPlaying = false;
            }
            this.onStateChange?.();
            return;
        }

        if (this.isPlaying) {
            this.stop();
        } else {
            this.playFrom(this.currentLineIndex);
        }
    }

    restart() {
        this.stop();
        this.currentLineIndex = 0;
        const audioEl = document.getElementById('custom-mp3-audio');
        if (audioEl && audioEl.getAttribute('src')) {
            audioEl.currentTime = 0;
            audioEl.play().catch(() => {});
            this.isPlaying = true;
            this.onStateChange?.();
            return;
        }
        this.playFrom(0);
    }

    stepLine(delta) {
        const lines = this.currentQuestion?.transcript;
        if (!lines) return;
        const nextLine = Math.max(0, Math.min(lines.length - 1, this.currentLineIndex + delta));
        this.stop();
        this.currentLineIndex = nextLine;
        this.playFrom(nextLine);
    }

    playSingleLine(lineIdx) {
        this.stop();
        this.currentLineIndex = lineIdx;
        this.playFrom(lineIdx, true);
    }

    playFrom(startIdx, singleOnly = false) {
        const q = this.currentQuestion;
        if (!q?.transcript || !('speechSynthesis' in window)) return;

        window.speechSynthesis.cancel();
        const token = ++this.playbackToken;
        this.isPlaying = true;
        this.currentLineIndex = startIdx;
        this.onStateChange?.();

        const rate = parseFloat(document.getElementById('select-speech-rate')?.value || '0.95');

        const speakNext = (idx) => {
            if (token !== this.playbackToken || idx >= q.transcript.length) {
                if (token === this.playbackToken) {
                    this.isPlaying = false;
                    this.currentLineIndex = 0;
                    this.onStateChange?.();
                }
                return;
            }

            this.currentLineIndex = idx;
            this.onStateChange?.();

            const line = q.transcript[idx];
            const cleanText = line.en.replace(/^\([A-D]\)\s*/i, '').replace(/^Question:\s*/i, '');
            const utter = new SpeechSynthesisUtterance(cleanText);
            const voice = this.pickVoiceForSpeaker(line.speaker);
            if (voice) {
                utter.voice = voice;
                utter.lang = voice.lang;
            } else {
                utter.lang = 'en-US';
            }
            utter.rate = rate;

            utter.onend = () => {
                if (token !== this.playbackToken) return;
                if (singleOnly) {
                    this.isPlaying = false;
                    this.onStateChange?.();
                } else {
                    setTimeout(() => speakNext(idx + 1), 320);
                }
            };
            utter.onerror = () => {
                if (token === this.playbackToken) {
                    this.isPlaying = false;
                    this.onStateChange?.();
                }
            };

            window.speechSynthesis.speak(utter);
        };

        speakNext(startIdx);
    }

    loadCustomMp3File(file) {
        if (!file) return;
        this.stop();
        if (this.customObjectUrl) URL.revokeObjectURL(this.customObjectUrl);
        this.customObjectUrl = URL.createObjectURL(file);

        const wrap = document.getElementById('custom-mp3-player-wrap');
        const nameEl = document.getElementById('custom-mp3-name');
        const audioEl = document.getElementById('custom-mp3-audio');
        if (wrap && nameEl && audioEl) {
            nameEl.textContent = file.name;
            audioEl.src = this.customObjectUrl;
            wrap.classList.remove('hidden');
            audioEl.play().catch(() => {});
            this.isPlaying = true;
            this.onStateChange?.();
        }
    }

    clearCustomMp3() {
        const wrap = document.getElementById('custom-mp3-player-wrap');
        const audioEl = document.getElementById('custom-mp3-audio');
        const inputEl = document.getElementById('custom-mp3-input');
        if (this.customObjectUrl) {
            URL.revokeObjectURL(this.customObjectUrl);
            this.customObjectUrl = null;
        }
        if (audioEl) {
            audioEl.pause();
            audioEl.removeAttribute('src');
        }
        if (inputEl) inputEl.value = '';
        if (wrap) wrap.classList.add('hidden');
        this.isPlaying = false;
        this.onStateChange?.();
    }
}
