const FEMALE_HINTS = ['aria', 'jenny', 'sonia', 'female', 'zira', 'samantha', 'victoria', 'karen'];
const MALE_HINTS = ['guy', 'andrew', 'ryan', 'david', 'daniel', 'mark', 'uk english male'];
const LINE_PAUSE_MS = 320;
const REWIND_SECONDS = 5;

function voiceScore({ name, lang }) {
    const lower = name.toLowerCase();
    let score = 0;
    if (/natural|neural|online/.test(lower)) score += 100;
    if (/google (us|uk) english/.test(lower)) score += 85;
    if (/aria|jenny|guy|andrew|sonia/.test(lower)) score += 50;
    if (/^en-(us|gb|au|ca)$/i.test(lang)) score += 20;
    return score;
}

function formatTime(seconds) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/**
 * One player for every listening question: recordings (`{ url }`) and transcripts read aloud by
 * the device (`{ lines }`). A file picked by the user replaces the device voice until cleared.
 */
export class AudioPlayer {
    constructor({ onChange, onEnded }) {
        this.onChange = onChange;
        this.onEnded = onEnded;
        this.source = null;
        this.fileUrl = null;
        this.speed = 1;

        this.voices = [];
        this.voiceIdx = null; // null picks a voice per speaker
        this.line = 0;
        this.isSpeaking = false;
        this.speechToken = 0;
        this.wakeLock = null;

        this.media = new Audio();
        this.media.preload = 'none';
        ['play', 'pause'].forEach(type => this.media.addEventListener(type, () => this.changed()));
        ['timeupdate', 'loadedmetadata', 'emptied'].forEach(type => this.media.addEventListener(type, () => this.onChange()));
        this.media.addEventListener('ended', () => this.onEnded());

        if ('mediaSession' in navigator) {
            // Controls on the lock screen, headphones and media keys.
            const actions = {
                play: () => this.play(),
                pause: () => this.pause(),
                seekbackward: () => this.rewind(),
                seekto: ({ seekTime }) => { this.media.currentTime = seekTime; }
            };
            Object.entries(actions).forEach(([action, handler]) => navigator.mediaSession.setActionHandler(action, handler));
        }
        if ('speechSynthesis' in window) {
            const loadVoices = () => {
                this.voices = speechSynthesis.getVoices()
                    .filter(v => v.lang.toLowerCase().startsWith('en'))
                    .sort((a, b) => voiceScore(b) - voiceScore(a));
            };
            loadVoices();
            speechSynthesis.addEventListener('voiceschanged', loadVoices);
        }
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.updateWakeLock();
        });
    }

    /** Whether the current source is read by the device rather than a recording. */
    get isSynthetic() {
        return Boolean(this.source?.lines) && !this.fileUrl;
    }

    get isPlaying() {
        return this.isSpeaking || !this.media.paused;
    }

    /** `title` names the recording on the lock screen. */
    load(source, title) {
        this.pause();
        this.source = source ?? null;
        this.line = 0;
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = source ? new MediaMetadata({ title, artist: 'TOEIC Master 2026' }) : null;
        }
        const url = this.source && (this.source.url ?? this.fileUrl);
        if (url) {
            this.media.src = url;
            this.media.playbackRate = this.speed;
        } else if (this.media.hasAttribute('src')) {
            this.media.removeAttribute('src');
            this.media.load();
        }
        this.onChange();
    }

    toggle() {
        if (this.isPlaying) this.pause();
        else this.play();
    }

    play() {
        if (this.isSynthetic) this.speakFrom(this.line);
        else this.media.play().catch(() => this.changed());
    }

    pause() {
        this.media.pause();
        if (this.isSpeaking) {
            this.stopSpeech();
            this.changed();
        }
    }

    /** `value` runs from 0 to 1. */
    seek(value) {
        if (this.isSynthetic) this.playLine(Math.min(this.source.lines.length - 1, Math.floor(value * this.source.lines.length)));
        else if (this.media.duration > 0) this.media.currentTime = value * this.media.duration;
    }

    /** Hear the last few seconds again; the device voice can only go back by whole lines. */
    rewind() {
        if (this.isSynthetic) {
            this.speakFrom(Math.max(0, this.line - 1));
            return;
        }
        this.media.currentTime = Math.max(0, this.media.currentTime - REWIND_SECONDS);
        this.play();
    }

    playLine(line) {
        this.speakFrom(line);
    }

    progress() {
        if (this.isSynthetic) {
            const { length } = this.source.lines;
            return { value: this.line / length, label: `${this.line + 1}/${length}` };
        }
        const { currentTime, duration } = this.media;
        return duration > 0
            ? { value: currentTime / duration, label: `${formatTime(currentTime)}/${formatTime(duration)}` }
            : { value: 0, label: '0:00' };
    }

    setSpeed(speed) {
        this.speed = speed;
        this.media.playbackRate = speed;
        if (this.isSpeaking) this.speakFrom(this.line);
    }

    setVoice(idx) {
        this.voiceIdx = idx;
        if (this.isSpeaking) this.speakFrom(this.line);
    }

    /** Pass null to return to the device voice. */
    useFile(file) {
        if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
        this.fileUrl = file ? URL.createObjectURL(file) : null;
        this.load(this.source, navigator.mediaSession?.metadata?.title);
    }

    changed() {
        this.updateWakeLock();
        this.onChange();
    }

    /** Keep the screen on while something is playing. The browser may refuse, which is harmless. */
    async updateWakeLock() {
        if (!('wakeLock' in navigator)) return;
        if (this.isPlaying) {
            if (this.wakeLock && !this.wakeLock.released) return;
            this.wakeLock = await navigator.wakeLock.request('screen').catch(() => null);
            if (this.isPlaying) return;
        }
        this.wakeLock?.release();
        this.wakeLock = null;
    }

    stopSpeech() {
        this.speechToken++;
        this.isSpeaking = false;
        if ('speechSynthesis' in window) speechSynthesis.cancel();
    }

    voiceFor(speaker) {
        if (this.voiceIdx !== null) return this.voices[this.voiceIdx];
        const hints = { woman: FEMALE_HINTS, man: MALE_HINTS, speaker: MALE_HINTS }[speaker.toLowerCase()] ?? [];
        return this.voices.find(v => hints.some(hint => v.name.toLowerCase().includes(hint))) ?? this.voices[0];
    }

    speakFrom(line) {
        if (!('speechSynthesis' in window)) return;
        this.stopSpeech();
        const token = this.speechToken;
        const { lines } = this.source;
        this.isSpeaking = true;
        this.line = line;
        this.changed();

        const { speaker, en } = lines[line];
        const utterance = new SpeechSynthesisUtterance(en.replace(/^(\([A-D]\)|Question:)\s*/i, ''));
        const voice = this.voiceFor(speaker);
        if (voice) utterance.voice = voice;
        utterance.lang = voice?.lang ?? 'en-US';
        utterance.rate = this.speed * 0.95;
        utterance.onend = () => {
            if (token !== this.speechToken) return;
            if (line + 1 < lines.length) {
                setTimeout(() => {
                    if (token === this.speechToken) this.speakFrom(line + 1);
                }, LINE_PAUSE_MS);
                return;
            }
            this.stopSpeech();
            this.line = 0;
            this.changed();
            this.onEnded();
        };
        utterance.onerror = () => {
            if (token !== this.speechToken) return;
            this.stopSpeech();
            this.changed();
        };
        speechSynthesis.speak(utterance);
    }
}
