import { VoiceConfig } from '../core/types';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string; confidence: number };
  }>;
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class NexaVoiceEngine {
  private recognition: SpeechRecognitionInstance | null = null;
  private audioCtx: AudioContext | null = null;
  private currentAudioSource: AudioBufferSourceNode | null = null;
  private cleanupRoboticChain: (() => void) | null = null;
  private ampRaf = 0;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private isListening = false;

  // VAD microphone monitoring state
  private vadStream: MediaStream | null = null;
  private vadAudioCtx: AudioContext | null = null;
  private vadRaf = 0;
  private vadActive = false;

  private resolveRecognitionLang(language: VoiceConfig['language']): string {
    if (language === 'ta-IN') return 'ta-IN';
    if (language === 'en-ta-mixed') return 'en-IN';
    return 'en-US';
  }

  public startListening(
    config: VoiceConfig,
    callbacks: {
      onInterim: (text: string) => void;
      onFinal: (text: string) => void;
      onWakeWordDetected?: () => void;
      onError: (msg: string) => void;
      onEnd: () => void;
    },
  ): boolean {
    if (!isSpeechRecognitionSupported()) {
      callbacks.onError('Speech recognition is not supported in this browser.');
      return false;
    }

    this.stopListening();

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const RecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecognitionCtor) return false;

    const rec = new RecognitionCtor();
    rec.continuous = config.micMode !== 'push-to-talk';
    rec.interimResults = true;
    rec.lang = this.resolveRecognitionLang(config.language);

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interim += transcript;
        }
      }

      if (interim.trim()) {
        callbacks.onInterim(interim.trim());
      }

      if (finalChunk.trim()) {
        const clean = finalChunk.trim();
        if (config.micMode === 'wake-word') {
          const wake = config.wakeWord.trim().toLowerCase() || 'hey nexa';
          const lower = clean.toLowerCase();
          if (lower.includes(wake)) {
            callbacks.onWakeWordDetected?.();
            const stripped = lower.replace(wake, '').trim();
            callbacks.onFinal(stripped || clean);
          }
        } else {
          callbacks.onFinal(clean);
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        callbacks.onError(`Microphone recognition error: ${ev.error}`);
      }
    };

    rec.onend = () => {
      this.isListening = false;
      callbacks.onEnd();
    };

    try {
      rec.start();
      this.recognition = rec;
      this.isListening = true;
      return true;
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : 'Unable to start microphone.');
      return false;
    }
  }

  public stopListening() {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors
      }
      this.recognition = null;
    }
    this.isListening = false;
  }

  public getListeningState(): boolean {
    return this.isListening;
  }

  public async startVADMonitoring(callbacks: {
    threshold?: number;
    onSpeechStart: () => void;
    onSpeechEnd: () => void;
    onLevel?: (rms: number) => void;
    onError?: (msg: string) => void;
  }): Promise<boolean> {
    this.stopVADMonitoring();
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      callbacks.onError?.('Microphone capture (getUserMedia) is unavailable in this environment.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const threshold = callbacks.threshold ?? 0.045;
      let aboveFrames = 0;
      let silenceStartedAt = 0;
      let speechRunning = false;

      this.vadStream = stream;
      this.vadAudioCtx = ctx;
      this.vadActive = true;

      const poll = () => {
        if (!this.vadActive) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const sample = (data[i] - 128) / 128;
          sum += sample * sample;
        }
        const rms = Math.sqrt(sum / data.length);
        callbacks.onLevel?.(rms);

        const now = performance.now();
        if (rms >= threshold) {
          aboveFrames += 1;
          silenceStartedAt = 0;
          if (!speechRunning && aboveFrames >= 2) {
            speechRunning = true;
            callbacks.onSpeechStart();
          }
        } else {
          aboveFrames = 0;
          if (speechRunning) {
            if (!silenceStartedAt) silenceStartedAt = now;
            if (now - silenceStartedAt > 480) {
              speechRunning = false;
              silenceStartedAt = 0;
              callbacks.onSpeechEnd();
            }
          }
        }

        this.vadRaf = requestAnimationFrame(poll);
      };

      this.vadRaf = requestAnimationFrame(poll);
      return true;
    } catch (err) {
      this.stopVADMonitoring();
      callbacks.onError?.(err instanceof Error ? err.message : 'Unable to start VAD microphone monitoring.');
      return false;
    }
  }

  public stopVADMonitoring() {
    this.vadActive = false;
    if (this.vadRaf) {
      cancelAnimationFrame(this.vadRaf);
      this.vadRaf = 0;
    }
    if (this.vadStream) {
      this.vadStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.vadStream = null;
    }
    if (this.vadAudioCtx) {
      try {
        void this.vadAudioCtx.close();
      } catch {
        // ignore
      }
      this.vadAudioCtx = null;
    }
  }

  public stopSpeaking() {
    if (this.ampRaf) {
      cancelAnimationFrame(this.ampRaf);
      this.ampRaf = 0;
    }
    if (this.cleanupRoboticChain) {
      try {
        this.cleanupRoboticChain();
      } catch {
        // Ignore cleanup errors
      }
      this.cleanupRoboticChain = null;
    }
    if (this.currentAudioSource) {
      try {
        this.currentAudioSource.stop();
      } catch {
        // Ignore already stopped
      }
      this.currentAudioSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.activeUtterance = null;
  }

  public async speak(
    text: string,
    config: VoiceConfig,
    callbacks: {
      onStart: () => void;
      onAmplitude: (amp: number) => void;
      onEnd: () => void;
      onFallbackNotice?: (msg: string) => void;
    },
    forceLocalOffline = false,
  ): Promise<void> {
    this.stopSpeaking();
    const cleanText = text.trim();
    if (!cleanText) {
      callbacks.onEnd();
      return;
    }

    const isOffline = forceLocalOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (config.ttsEngine === 'gemini' && !isOffline) {
      try {
        const res = await fetch('/api/ai/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            voiceName: config.geminiVoiceName,
            style: config.voiceStyle,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { audioBase64?: string };
          if (data.audioBase64) {
            await this.playWavWithAnalyser(data.audioBase64, config, callbacks);
            return;
          }
        }
      } catch {
        // Fall through to browser Web Speech synthesis
      }
      callbacks.onFallbackNotice?.('Using browser voice synthesis fallback.');
    }

    this.speakWithBrowserSynthesis(cleanText, config, callbacks);
  }

  private async playWavWithAnalyser(
    base64Wav: string,
    config: VoiceConfig,
    callbacks: {
      onStart: () => void;
      onAmplitude: (amp: number) => void;
      onEnd: () => void;
    },
  ) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    const binary = atob(base64Wav);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const audioBuffer = await this.audioCtx.decodeAudioData(bytes.buffer.slice(0));
    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = config.speed;

    const masterGain = this.audioCtx.createGain();
    masterGain.gain.value = config.volume;

    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 256;
    const freqData = new Uint8Array(analyser.frequencyBinCount);

    if (config.roboticTone) {
      // Subtle futuristic companion voice chain: warm dry core + modulated metallic vocal sheen
      const dryGain = this.audioCtx.createGain();
      dryGain.gain.value = 0.78;

      const wetFilter = this.audioCtx.createBiquadFilter();
      wetFilter.type = 'bandpass';
      wetFilter.frequency.value = 1480;
      wetFilter.Q.value = 1.15;

      const carrier = this.audioCtx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = 92;

      const modDepth = this.audioCtx.createGain();
      modDepth.gain.value = 0.22;

      const modulatedGain = this.audioCtx.createGain();
      modulatedGain.gain.value = 0.24;

      const compressor = this.audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.ratio.value = 3.5;

      carrier.connect(modDepth);
      modDepth.connect(modulatedGain.gain);

      source.connect(dryGain);
      dryGain.connect(compressor);

      source.connect(wetFilter);
      wetFilter.connect(modulatedGain);
      modulatedGain.connect(compressor);

      compressor.connect(analyser);
      carrier.start();

      this.cleanupRoboticChain = () => {
        try {
          carrier.stop();
          carrier.disconnect();
        } catch {
          // Ignore already stopped oscillator
        }
      };
    } else {
      source.connect(analyser);
      this.cleanupRoboticChain = null;
    }

    analyser.connect(masterGain);
    masterGain.connect(this.audioCtx.destination);

    this.currentAudioSource = source;
    callbacks.onStart();

    let stopped = false;
    const sampleAmplitude = () => {
      if (stopped) return;
      analyser.getByteTimeDomainData(freqData);
      let sum = 0;
      for (let i = 0; i < freqData.length; i++) {
        const v = (freqData[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / freqData.length);
      callbacks.onAmplitude(Math.min(1, rms * 4.5));
      this.ampRaf = requestAnimationFrame(sampleAmplitude);
    };
    this.ampRaf = requestAnimationFrame(sampleAmplitude);

    source.onended = () => {
      stopped = true;
      cancelAnimationFrame(this.ampRaf);
      this.cleanupRoboticChain?.();
      this.cleanupRoboticChain = null;
      this.currentAudioSource = null;
      callbacks.onAmplitude(0);
      callbacks.onEnd();
    };
    source.start(0);
  }

  private speakWithBrowserSynthesis(
    text: string,
    config: VoiceConfig,
    callbacks: {
      onStart: () => void;
      onAmplitude: (amp: number) => void;
      onEnd: () => void;
    },
  ) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      callbacks.onEnd();
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = this.resolveRecognitionLang(config.language);
    utter.rate = config.speed;
    utter.pitch = config.roboticTone ? Math.max(0.75, Math.min(1.45, config.pitch * 0.94)) : config.pitch;
    utter.volume = config.volume;

    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      const langPrefix = config.language === 'ta-IN' ? 'ta' : config.language === 'en-ta-mixed' ? 'en-in' : 'en';
      let matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
      if (matching.length === 0 && config.language === 'en-ta-mixed') {
        matching = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
      }
      const genderHint =
        config.voiceGender === 'female'
          ? /female|zira|aria|samantha|google uk english female/i
          : /male|david|mark|alex|google uk english male/i;
      const picked = matching.find((v) => genderHint.test(v.name)) || matching[0] || voices[0];
      if (picked) utter.voice = picked;
    }

    let speakingActive = false;
    let t0 = performance.now();

    const animateMouthCadence = () => {
      if (!speakingActive) return;
      const elapsed = (performance.now() - t0) / 1000;
      const amp = 0.28 + Math.abs(Math.sin(elapsed * 13.5) * Math.cos(elapsed * 5.2)) * 0.68;
      callbacks.onAmplitude(amp);
      this.ampRaf = requestAnimationFrame(animateMouthCadence);
    };

    utter.onstart = () => {
      speakingActive = true;
      t0 = performance.now();
      callbacks.onStart();
      animateMouthCadence();
    };

    utter.onboundary = () => {
      callbacks.onAmplitude(0.85);
    };

    utter.onend = () => {
      speakingActive = false;
      cancelAnimationFrame(this.ampRaf);
      callbacks.onAmplitude(0);
      callbacks.onEnd();
    };

    utter.onerror = () => {
      speakingActive = false;
      cancelAnimationFrame(this.ampRaf);
      callbacks.onAmplitude(0);
      callbacks.onEnd();
    };

    this.activeUtterance = utter;
    window.speechSynthesis.speak(utter);
  }
}
