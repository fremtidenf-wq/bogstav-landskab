/**
 * Dansk tale- og lydeffekt-motor til 3D Bogstav-Landskab.
 * - Bruger Web Speech API (da-DK) til intro-sætninger, bogstav+dyr/værktøj/frugt og færdige ord.
 * - Bruger Web Audio API til fysiske lyde: rullelyd, vandplask, rigtigt bogstav,
 *   sejrsfanfare samt en humoristisk, lidt afvisende brummen ved forkert bogstav.
 */

export class DanishAudioService {
  constructor() {
    this.ctx = null;
    this.danishVoice = null;
    this.unlocked = false;
    this.speechToken = 0;

    // Kontinuerlig rullelyd
    this.rollGain = null;
    this.rollFilter = null;

    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      const daVoices = voices.filter(
        (v) => v.lang && v.lang.toLowerCase().startsWith('da')
      );
      if (daVoices.length > 0) {
        // Foretræk Microsoft Natural / Online danske stemmer, derefter Helle eller øvrige da-DK
        this.danishVoice =
          daVoices.find((v) => /natural|christel|jeppe/i.test(v.name)) ||
          daVoices.find((v) => /helle/i.test(v.name)) ||
          daVoices[0];
      }
    };

    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  unlock() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this._setupRollingNoise();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.unlocked = true;
  }

  _setupRollingNoise() {
    if (!this.ctx) return;
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.5;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.frequency.value = 260;
    this.rollFilter.Q.value = 1.2;

    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0.0;

    noise.connect(this.rollFilter);
    this.rollFilter.connect(this.rollGain);
    this.rollGain.connect(this.ctx.destination);
    noise.start();
  }

  updateRollingSound(speed, inWater = false) {
    if (!this.ctx || !this.rollGain || !this.rollFilter) return;
    const now = this.ctx.currentTime;
    const norm = Math.min(1, Math.max(0, (speed - 0.15) / 7.5));
    const targetGain = norm * (inWater ? 0.09 : 0.045);
    const targetFreq = inWater ? 420 + norm * 380 : 190 + norm * 280;

    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.06);
    this.rollFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
  }

  /**
   * Læser en dansk tekst højt og returnerer et Promise, der løses når talen er færdig.
   */
  speak(text, { rate = 0.94, pitch = 1.04, interrupt = true } = {}) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setTimeout(resolve, 450);
        return;
      }

      const synth = window.speechSynthesis;
      const myToken = ++this.speechToken;

      if (interrupt) {
        synth.cancel();
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'da-DK';
      if (this.danishVoice) {
        utter.voice = this.danishVoice;
      }
      utter.rate = rate;
      utter.pitch = pitch;
      utter.volume = 1.0;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      // Sikkerheds-timeout hvis browserens onend ikke affyres
      const fallbackMs = Math.max(1600, text.length * 115);
      const timer = setTimeout(finish, fallbackMs);

      utter.onend = () => {
        clearTimeout(timer);
        finish();
      };
      utter.onerror = () => {
        clearTimeout(timer);
        finish();
      };

      // Lille delay efter cancel() sikrer stabil oplæsning i Edge/Chromium på Windows
      setTimeout(() => {
        if (myToken !== this.speechToken && interrupt) {
          clearTimeout(timer);
          finish();
          return;
        }
        synth.speak(utter);
      }, 45);
    });
  }

  /**
   * Legende, lidt afvisende brummen ("buhm-brrrm") når et forkert bogstav rammes.
   */
  playWrongBuzz() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const playNote = (startOffset, duration, freqStart, freqEnd, gainPeak) => {
      const t0 = now + startOffset;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const vibrato = this.ctx.createOscillator();
      const vibratoGain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(freqStart, t0);
      osc1.frequency.exponentialRampToValueAtTime(freqEnd, t0 + duration);
      osc2.frequency.setValueAtTime(freqStart * 0.5, t0);
      osc2.frequency.exponentialRampToValueAtTime(freqEnd * 0.5, t0 + duration);

      // Lille "brumme"-vibrato
      vibrato.frequency.value = 19;
      vibratoGain.gain.value = 4.5;
      vibrato.connect(vibratoGain);
      vibratoGain.connect(osc1.frequency);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(390, t0);
      filter.frequency.exponentialRampToValueAtTime(220, t0 + duration);
      filter.Q.value = 2.4;

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.025);
      gain.gain.setValueAtTime(gainPeak * 0.85, t0 + duration * 0.65);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      vibrato.start(t0);
      osc1.start(t0);
      osc2.start(t0);
      vibrato.stop(t0 + duration + 0.02);
      osc1.stop(t0 + duration + 0.02);
      osc2.stop(t0 + duration + 0.02);
    };

    // To-tonet "mm-brrrm"
    playNote(0.0, 0.13, 150, 136, 0.22);
    playNote(0.15, 0.31, 128, 92, 0.26);
  }

  /**
   * Glad klokke-klang når det rigtige bogstav findes.
   */
  playCorrectChime(stepIndex = 0) {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const baseFreq = scale[stepIndex % scale.length];

    [baseFreq, baseFreq * 1.5].forEach((freq, idx) => {
      const t0 = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.2, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }

  /**
   * Lille sejrsfanfare når et helt ord på himlen er stavet færdigt.
   */
  playWordFanfare() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.11;
      const dur = idx === notes.length - 1 ? 0.6 : 0.24;
      const osc = this.ctx.createOscillator();
      const oscHarm = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      oscHarm.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      oscHarm.frequency.setValueAtTime(freq * 2, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      osc.connect(gain);
      oscHarm.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(t0);
      oscHarm.start(t0);
      osc.stop(t0 + dur + 0.03);
      oscHarm.stop(t0 + dur + 0.03);
    });
  }

  /**
   * Blødt vandplask når kuglen ruller ud i en lav sø.
   */
  playWaterSplash() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.26;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.35));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + dur);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }
}
