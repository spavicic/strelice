let ctx = null;

export const sfx = {
  enabled: true,
  ac() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  },
  tone(f1, f2, dur, type = 'sine', vol = 0.12) {
    if (!this.enabled) return;
    const c = this.ac(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur);
  },
  whoosh() { this.tone(420, 1100, 0.14, 'triangle', 0.1); },
  bump() { this.tone(170, 70, 0.22, 'square', 0.06); },
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.2, 'triangle', 0.1), i * 110)); },
  // spoken word (English voice)
  say(text) {
    if (!this.enabled || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 1.05; u.pitch = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  },
  crack() { this.tone(1800, 600, 0.09, 'square', 0.05); setTimeout(() => this.tone(1300, 500, 0.07, 'square', 0.04), 60); },
  locked() { this.tone(260, 220, 0.12, 'triangle', 0.08); setTimeout(() => this.tone(260, 220, 0.12, 'triangle', 0.08), 140); },
  lose() { this.tone(320, 90, 0.55, 'sawtooth', 0.06); },
};
