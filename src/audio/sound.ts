/** All sound is synthesised. Nothing is loaded, nothing plays before the first touch. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private bed!: GainNode;
  private low!: BiquadFilterNode;
  private tense!: GainNode;
  private noise!: AudioBuffer;
  private wash!: GainNode;
  private washTone!: BiquadFilterNode;
  on = true;
  ambient = true;
  haptics = true;
  private active = false;

  /** Browsers only allow audio after a touch. */
  wake(): void {
    if (!this.on && !this.ambient) return;
    if (!this.ctx) {
      try {
        this.build();
      } catch {
        return;
      }
    }
    if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume();
  }
  private build(): void {
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.out = c.createGain();
    this.out.gain.value = 0.85;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      b = b * 0.97 + (Math.random() * 2 - 1) * 0.03;
      d[i] = b * 9;
    }
    // ambient bed: a low open fifth, blood rushing through a filter, and a close semitone for tension
    this.bed = c.createGain();
    this.bed.gain.value = 0;
    this.low = c.createBiquadFilter();
    this.low.type = 'lowpass';
    this.low.frequency.value = 220;
    this.low.connect(this.bed).connect(this.out);
    for (const [f, g] of [[55, 0.5], [82.4, 0.32], [110.3, 0.2], [164.6, 0.1]] as const) this.osc(f, 'triangle', g, this.low);
    this.tense = c.createGain();
    this.tense.gain.value = 0;
    this.tense.connect(this.bed);
    this.osc(116.5, 'triangle', 0.3, this.tense);
    this.osc(155.6, 'sine', 0.22, this.tense);
    this.wash = c.createGain();
    this.wash.gain.value = 0;
    this.washTone = c.createBiquadFilter();
    this.washTone.type = 'bandpass';
    this.washTone.frequency.value = 300;
    this.washTone.Q.value = 0.7;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    n.connect(this.washTone).connect(this.wash).connect(this.out);
    n.start();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void c.suspend();
      else if (this.active) void c.resume();
    });
    this.active = true;
  }
  private osc(f: number, type: OscillatorType, g: number, to: AudioNode): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = Math.random() * 8 - 4;
    const a = c.createGain();
    a.gain.value = g;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.05 + Math.random() * 0.11;
    const depth = c.createGain();
    depth.gain.value = g * 0.4;
    lfo.connect(depth).connect(a.gain);
    o.connect(a).connect(to);
    o.start();
    lfo.start();
  }

  /** Follow the body: effort 0..1, trouble 0..1, flow in L/min. */
  mood(effort: number, trouble: number, flow: number): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const on = this.ambient ? 1 : 0;
    this.bed.gain.setTargetAtTime(on * (0.05 + 0.1 * effort), t, 0.8);
    this.low.frequency.setTargetAtTime(170 + 700 * effort, t, 0.9);
    this.tense.gain.setTargetAtTime(trouble * 0.8, t, 0.5);
    this.wash.gain.setTargetAtTime(on * Math.min(0.05, flow * 0.003), t, 0.6);
    this.washTone.frequency.setTargetAtTime(220 + flow * 32, t, 0.6);
  }

  private blip(f: number, to: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    const c = this.ctx;
    if (!c || !this.on) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private hiss(dur: number, f: number, gain: number): void {
    const c = this.ctx;
    if (!c || !this.on) return;
    const t = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    const b = c.createBiquadFilter();
    b.type = 'bandpass';
    b.frequency.setValueAtTime(f, t);
    b.frequency.exponentialRampToValueAtTime(f * 2.4, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(b).connect(g).connect(this.out);
    n.start(t, Math.random());
    n.stop(t + dur);
  }
  buzz(ms: number | number[]): void {
    if (this.haptics) navigator.vibrate?.(ms);
  }

  /** The two heart sounds. Higher pressure closes the valves harder. */
  beat(hr: number, pa: number, loud: number): void {
    const g = (0.1 + 0.16 * loud) * Math.min(1.2, 0.4 + pa / 150);
    this.blip(66, 38, 0.13, g);
    this.blip(92, 52, 0.09, g * 0.6, 'sine', Math.min(0.3, 18 / hr));
  }
  /** One soft note, for a delivery. */
  note(f: number, gain = 0.045): void { this.blip(f, f, 0.32, gain, 'triangle'); }
  start(): void { this.hiss(0.25, 500, 0.12); }
  snap(): void { this.blip(520, 780, 0.07, 0.09, 'triangle'); this.buzz(8); }
  place(): void { this.blip(260, 520, 0.16, 0.14, 'triangle'); this.hiss(0.4, 380, 0.22); this.buzz(16); }
  size(n: number): void { this.blip(640 / 2 ** (n / 6), 600 / 2 ** (n / 6), 0.07, 0.1, 'triangle'); this.buzz(5); }
  drop(): void { this.blip(300, 150, 0.16, 0.07); }
  tap(): void { this.blip(420, 400, 0.04, 0.05, 'triangle'); }
  go(): void { this.blip(110, 330, 0.5, 0.16, 'triangle'); this.hiss(0.7, 260, 0.3); this.buzz([12, 40, 20]); }
  nerve(): void { this.blip(1500, 900, 0.06, 0.05, 'square'); }
  phase(): void { this.blip(392, 392, 0.14, 0.07, 'triangle'); this.blip(523, 523, 0.18, 0.06, 'triangle', 0.09); }
  win(medal: number): void {
    [262, 330, 392, 523, 659].slice(0, 3 + Math.min(2, medal)).forEach((f, i) => this.blip(f, f, 0.55, 0.11, 'triangle', i * 0.1));
    this.buzz([20, 50, 20, 50, 40]);
  }
  fail(): void { this.blip(196, 92, 0.9, 0.16, 'triangle'); this.blip(185, 87, 0.9, 0.1, 'triangle', 0.05); this.buzz([60, 60, 60]); }
}
