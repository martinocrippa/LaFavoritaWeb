// Chiptune music played from notes (author 14/12: "componi tu la musica chiptune", a mix of folk, punk and
// rock; audio spec, "Catalogo musicale"). Each song in data/music.json is a list of sections of bars: one
// chord per bar (or two, half a bar each) and a lead melody in eighth notes. The style of a section gives
// the drums, bass, guitar and accordion patterns built on the chords:
//   folk      oom-pah: kick on the beat, snare and accordion on the off-beat, bass root–fifth;
//   punk      fast eighths: palm-muted power chords and bass, driving kick and snare;
//   folkpunk  the two together: oom-pah drums with punk guitar and the accordion;
//   rock      ringing power chords, a rock beat;
//   half      a breather at half time.
// No recordings: a few oscillators per step, scheduled a fraction of a second ahead (light on the Pi).

import musicJson from '../../data/music.json' with { type: 'json' };

export type Style = 'folk' | 'punk' | 'folkpunk' | 'rock' | 'half';

export interface SectionDef {
  style: Style;
  /** One chord per bar; "G D" = two chords, half a bar each. Chords: root (C, F#, Bb…) + "" major, "m" minor, "5" power. */
  chords: string[];
  /** The lead, 8 eighth notes per bar: a note (E5, F#4), "-" holds the previous, "." rest; "|" only separates bars. */
  lead?: string;
  /** A drum fill on the last bar. */
  fill?: boolean;
}

export interface SongDef {
  bpm: number;
  /** Section names in order; "name:style" plays a section in another style. */
  order: string[];
  sections: Record<string, SectionDef>;
  /** false: played once (the jingles). */
  loop?: boolean;
  /** Volume of each part. */
  mix?: Partial<Record<Part, number>>;
}

export type Part = 'lead' | 'bass' | 'guitar' | 'accordion' | 'drums';

export interface MusicData {
  songs: Record<string, SongDef>;
}

export const MUSIC = musicJson as unknown as MusicData;

/** Drum, bass, guitar and accordion patterns of a style, 16 steps a bar (see the file's header). */
export const STYLES: Record<Style, { kick: string; snare: string; hat: string; bass: string; guitar: string; accordion: string }> = {
  folk: { kick: 'x...x...x...x...', snare: '..x...x...x...x.', hat: '................', bass: 'R...5...R...5...', guitar: '................', accordion: '..x...x...x...x.' },
  punk: { kick: 'x...x.x.x...x.x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'R.R.R.R.R.R.R.R.', guitar: 'x.x.x.x.x.x.x.x.', accordion: '................' },
  folkpunk: { kick: 'x...x...x...x...', snare: '..x...x...x...x.', hat: 'x.x.x.x.x.x.x.x.', bass: 'R.R.5.5.R.R.5.5.', guitar: 'x.x.x.x.x.x.x.x.', accordion: '..x...x...x...x.' },
  rock: { kick: 'x......xx.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'R.R.R.R.R.R.R.R.', guitar: 'X.......X.......', accordion: '................' },
  half: { kick: 'x.......x.......', snare: '........x.......', hat: 'x...x...x...x...', bass: 'R-------5-------', guitar: 'X---------------', accordion: 'x-------x-------' },
};
const FILL = '....x...x.xxxxxx';

const NOTE = /^([A-G])([#b]?)(-?\d)$/;
const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** MIDI number of a note name (A4 = 69), or null. */
export function midiOf(name: string): number | null {
  const m = NOTE.exec(name);
  if (!m) return null;
  return 12 * (Number(m[3]) + 1) + (SEMI[m[1] as string] as number) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export const freqOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export interface Chord {
  /** Root pitch class 0–11. */
  root: number;
  quality: '' | 'm' | '5';
}

const CHORD = /^([A-G])([#b]?)(m|5)?$/;

export function chordOf(name: string): Chord | null {
  const m = CHORD.exec(name);
  if (!m) return null;
  const root = ((SEMI[m[1] as string] as number) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  return { root, quality: (m[3] ?? '') as Chord['quality'] };
}

/** A note to play: step from the song start, length in steps, MIDI pitches, part. */
export interface Hit {
  step: number;
  len: number;
  notes: number[];
  part: Part | 'kick' | 'snare' | 'hat';
}

/** Splits a pattern into its steps (spaces and bar marks ignored). */
const steps = (p: string): string[] => p.replace(/[\s|]/g, '').split('');

/** Hits of a style's pattern over one bar of a chord (or two half bars). */
function patternHits(pattern: string, from: number, chords: Chord[], part: Part, voicing: (c: Chord, symbol: string) => number[]): Hit[] {
  const out: Hit[] = [];
  const s = steps(pattern);
  for (let i = 0; i < 16; i++) {
    const sym = s[i] ?? '.';
    if (sym === '.' || sym === '-') continue;
    let len = 1;
    while (i + len < 16 && s[i + len] === '-') len++;
    // A ringing chord ('X') lasts until the next hit.
    if (sym === 'X') while (i + len < 16 && s[i + len] === '.') len++;
    const chord = chords[chords.length > 1 && i >= 8 ? 1 : 0] as Chord;
    out.push({ step: from + i, len, notes: voicing(chord, sym), part });
  }
  return out;
}

const third = (c: Chord) => (c.quality === 'm' ? 3 : 4);

/** Every hit of a song, in step order, and its length in steps. */
export function arrange(song: SongDef): { hits: Hit[]; length: number } {
  const hits: Hit[] = [];
  let at = 0;
  for (const entry of song.order) {
    const [name, styleOver] = entry.split(':') as [string, string | undefined];
    const sec = song.sections[name];
    if (!sec) throw new Error(`music: section ${name} missing`);
    const style = STYLES[(styleOver ?? sec.style) as Style];
    if (!style) throw new Error(`music: style ${styleOver ?? sec.style} unknown`);
    // Lead: eighth notes over the whole section.
    const lead = sec.lead ? sec.lead.replace(/\|/g, ' ').trim().split(/\s+/) : [];
    for (let i = 0; i < lead.length; i++) {
      const tok = lead[i] as string;
      if (tok === '-' || tok === '.') continue;
      const midi = midiOf(tok);
      if (midi === null) throw new Error(`music: note ${tok} in ${name}`);
      let len = 1;
      while (lead[i + len] === '-') len++;
      hits.push({ step: at + i * 2, len: len * 2, notes: [midi], part: 'lead' });
    }
    sec.chords.forEach((bar, b) => {
      const chords = bar.trim().split(/\s+/).map((c) => {
        const ch = chordOf(c);
        if (!ch) throw new Error(`music: chord ${c} in ${name}`);
        return ch;
      });
      const from = at + b * 16;
      const last = b === sec.chords.length - 1;
      hits.push(...patternHits(style.bass, from, chords, 'bass', (c, sym) => [36 + c.root + (sym === '5' ? 7 : sym === '8' ? 12 : 0)]));
      hits.push(...patternHits(style.guitar, from, chords, 'guitar', (c) => [48 + c.root, 48 + c.root + 7, 60 + c.root]));
      hits.push(...patternHits(style.accordion, from, chords, 'accordion', (c) => [60 + c.root, 60 + c.root + third(c), 67 + c.root].map((n) => (n > 72 ? n - 12 : n))));
      for (const [part, p] of [['kick', style.kick], ['snare', last && sec.fill ? FILL : style.snare], ['hat', style.hat]] as const) {
        steps(p).forEach((sym, i) => {
          if (sym === 'x') hits.push({ step: from + i, len: 1, notes: [], part });
        });
      }
    });
    at += sec.chords.length * 16;
  }
  hits.sort((a, b) => a.step - b.step);
  return { hits, length: at };
}

const MIX: Record<Part, number> = { lead: 0.16, bass: 0.22, guitar: 0.07, accordion: 0.06, drums: 0.5 };

/** Plays one song on `out`, a little ahead of time; stop() fades it out. */
export class SongPlayer {
  private readonly ctx: AudioContext;
  private readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly drive: WaveShaperNode;
  private readonly hits: Hit[];
  private readonly length: number;
  private readonly stepSeconds: number;
  private readonly loop: boolean;
  private readonly mix: Record<Part, number>;
  private start = 0;
  private next = 0;
  private timer = 0;

  constructor(ctx: AudioContext, dest: AudioNode, noise: AudioBuffer, song: SongDef, gain: number) {
    this.ctx = ctx;
    this.noise = noise;
    const { hits, length } = arrange(song);
    this.hits = hits;
    this.length = length;
    this.stepSeconds = 60 / song.bpm / 4;
    this.loop = song.loop !== false;
    this.mix = { ...MIX, ...song.mix };
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(gain, ctx.currentTime, 0.3);
    this.out.connect(dest);
    // The guitars' fuzz: a soft clip.
    this.drive = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 4);
    }
    this.drive.curve = curve;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    this.drive.connect(tone);
    tone.connect(this.out);
    this.start = ctx.currentTime + 0.1;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 50);
  }

  /** Schedules the hits of the next 0.25 s. */
  private tick(): void {
    const now = this.ctx.currentTime;
    const horizon = now + 0.25;
    for (;;) {
      const lap = Math.floor(this.next / this.hits.length);
      const hit = this.hits[this.next % this.hits.length];
      if (!hit || (!this.loop && lap > 0)) return this.stopTimer();
      const t = this.start + (lap * this.length + hit.step) * this.stepSeconds;
      if (t > horizon) return;
      // A tab in the background lets the timer sleep: what fell behind is skipped, not played in a heap.
      if (t >= now - 0.05) this.play(hit, t);
      this.next++;
    }
  }

  private stopTimer(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
  }

  stop(): void {
    this.stopTimer();
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.25);
    window.setTimeout(() => this.out.disconnect(), 1500);
  }

  private envelope(t: number, dur: number, level: number, attack = 0.005): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level, t + Math.max(attack, dur - 0.03));
    g.gain.linearRampToValueAtTime(0, t + dur);
    return g;
  }

  private tone(type: OscillatorType, freq: number, t: number, dur: number, to: AudioNode, detune = 0): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(t: number, dur: number, level: number, filter: BiquadFilterType, freq: number): void {
    const b = this.ctx.createBufferSource();
    b.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    b.connect(f);
    f.connect(g);
    g.connect(this.out);
    b.start(t, Math.random() * 0.5);
    b.stop(t + dur + 0.02);
  }

  private play(h: Hit, t: number): void {
    const dur = h.len * this.stepSeconds;
    const m = this.mix;
    switch (h.part) {
      case 'kick': {
        const o = this.ctx.createOscillator();
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(m.drums, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        o.connect(g);
        g.connect(this.out);
        o.start(t);
        o.stop(t + 0.18);
        return;
      }
      case 'snare':
      {
        this.burst(t, 0.13, m.drums * 0.45, 'bandpass', 1900);
        const body = this.envelope(t, 0.06, m.drums * 0.3);
        body.connect(this.out);
        this.tone('triangle', 185, t, 0.06, body);
        return;
      }
      case 'hat':
        this.burst(t, 0.035, m.drums * 0.18, 'highpass', 7000);
        return;
      case 'lead': {
        // A square lead with a little vibrato after the attack: a whistle or a cheap synth.
        const g = this.envelope(t, dur * 0.95, m.lead, 0.01);
        g.connect(this.out);
        const o = this.ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = freqOf(h.notes[0] as number);
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = 5.5;
        const depth = this.ctx.createGain();
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(dur > 0.25 ? 12 : 0, t + Math.min(0.2, dur));
        lfo.connect(depth);
        depth.connect(o.detune);
        o.connect(g);
        o.start(t);
        lfo.start(t);
        o.stop(t + dur + 0.02);
        lfo.stop(t + dur + 0.02);
        return;
      }
      case 'bass': {
        const g = this.envelope(t, dur * 0.9, m.bass);
        g.connect(this.out);
        this.tone('triangle', freqOf(h.notes[0] as number), t, dur, g);
        const s = this.envelope(t, dur * 0.9, m.bass * 0.25);
        s.connect(this.out);
        this.tone('square', freqOf(h.notes[0] as number), t, dur, s);
        return;
      }
      case 'guitar': {
        // Power chord into the fuzz; short when palm-muted.
        const g = this.envelope(t, dur * 0.85, m.guitar);
        g.connect(this.drive);
        for (const n of h.notes) this.tone('sawtooth', freqOf(n), t, dur, g, (Math.random() - 0.5) * 10);
        return;
      }
      case 'accordion': {
        // Two reeds a little out of tune: the accordion's wobble.
        const g = this.envelope(t, dur * 0.8, m.accordion, 0.02);
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1800;
        g.connect(f);
        f.connect(this.out);
        for (const n of h.notes) {
          this.tone('square', freqOf(n), t, dur, g, -7);
          this.tone('square', freqOf(n), t, dur, g, 7);
        }
        return;
      }
    }
  }
}
