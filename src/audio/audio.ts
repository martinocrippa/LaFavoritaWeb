// Sound (audio spec, COD-009): engines whose pitch follows the rev counter, race and menu effects,
// synthesised from the recipes in data/audio.json until real recordings replace them: a recipe with a `file`
// plays that file once it is loaded (the synthesis is heard until then, or if the file fails), and the music
// of each moment is a file in `music` (silence while it has none). Files sit in public/audio/. Effects of
// the human players come first; AI-only events are heard only when loud, and attenuated; at most
// `maxVoices` play together. Each player's sounds are panned towards their view of the split screen.
// The browser opens the audio only after a key or a click: until then everything is silent.

import audioJson from '../../data/audio.json' with { type: 'json' };
import { maxSpeedOf, type RaceEvent, type RaceState, type Racer } from '../core/state.ts';
import { LOGICAL_WIDTH, splitLayout } from '../render/layout.ts';
import { climbOf, segmentAt } from '../engine/track.ts';
import { MUSIC, SongPlayer } from './music.ts';
import { voiceFile, voiceFiles } from './voices.ts';

export interface SoundLayer {
  wave: OscillatorType | 'noise';
  f0?: number;
  f1?: number;
  dur: number;
  gain: number;
  delay?: number;
  filter?: { type: BiquadFilterType; freq: number };
  /** Vibrato: `rate` times a second, `depth` cents (bleats, whinnies). */
  vib?: { rate: number; depth: number };
}
export interface SoundRecipe {
  priority: number;
  layers: SoundLayer[];
  /** A recording that replaces the layers, path from the site root (e.g. `audio/sfx/hit.ogg`). */
  file?: string;
  /** Volume of the recording (default 1). */
  gain?: number;
}
/** A piece of the audio spec's music catalogue: its file (empty = silence for now). */
export interface MusicPiece {
  file: string;
  gain?: number;
  /** false for the jingles: played once. */
  loop?: boolean;
}
export interface EngineFamily {
  base: number;
  range: number;
  wave: OscillatorType;
  filter: number;
  gain: number;
}
export interface AudioData {
  maxVoices: number;
  /** Volume of the drivers' spoken lines (D354). */
  voiceLineGain?: number;
  variation: { pitch: number; gain: number; engineWander: number; enginePutt: number; offThrottle: number };
  aiEventGain: number;
  engines: Record<string, EngineFamily>;
  engineOf: Record<string, string>;
  opponentEngine: { range: number; gain: number };
  sounds: Record<string, SoundRecipe>;
  music: Record<string, MusicPiece>;
}

export const AUDIO = audioJson as unknown as AudioData;

/** Rev counter 0..1 for a speed share: four gears, the needle drops at each change (shared with the HUD). */
export function engineRpm(pct: number, countdown: boolean, stunned: boolean, climb = 0, gas = 1): number {
  if (countdown) return 0.15;
  if (stunned) return 0.1;
  // Four gears: the revs climb in each and drop at the shift; at the racer's own top speed the
  // engine screams in the last gear (author 11/12: first and flat out, it was not revving, because
  // the top speed fell exactly on a shift and the needle went back to the bottom).
  // Uphill (climb 0..1) the engine labours: it holds each gear longer and runs higher; off the gas
  // the revs fall back, on the brake further (author 11/12, D269).
  const up = Math.max(0, Math.min(1, climb));
  const gears = 4;
  const x = Math.min(1, Math.max(0, pct)) * gears * (1 - 0.18 * up);
  const gear = Math.min(gears - 1, Math.floor(x));
  const revs = 0.2 + (x - gear) * 0.72 + gear * 0.03 + 0.16 * up;
  const pedal = gas > 0 ? 1 : gas < 0 ? 0.55 : 0.72;
  return Math.min(1, Math.max(0.12, revs * pedal));
}

export { climbOf } from '../engine/track.ts';

/** Where the game is, for the music (audio spec, "Catalogo musicale"). */
export type MusicMoment =
  | { kind: 'title' | 'menu' | 'garage' }
  | { kind: 'race'; track: string }
  | { kind: 'raceOver'; humanWon: boolean };

/**
 * The piece for a moment: the main theme on the title, the garage theme in menus and garage, the track's
 * own in a race (data/tracks.json `music`), a jingle when it ends.
 */
export function musicFor(m: MusicMoment): string {
  switch (m.kind) {
    case 'title':
      return 'main_theme';
    case 'race':
      return m.track;
    case 'raceOver':
      return m.humanWon ? 'victory' : 'defeat';
    default:
      return 'garage_theme';
  }
}

export interface Cue {
  /** Recipe key in data/audio.json. */
  sound: string;
  gain: number;
  /** -1 left .. 1 right. */
  pan: number;
  priority: number;
}

/** Stereo position of each human's view (split screen: the left column left, the right one right). */
export function viewPans(humans: number): number[] {
  return splitLayout(humans).views.map((v) => Math.max(-1, Math.min(1, ((v.x + v.width / 2) / LOGICAL_WIDTH - 0.5) * 1.6)));
}

const AI_HEARD = new Set(['boom', 'explosion']);
/** Seconds between two complaints of the same driver. */
const VOICE_GAP = 3;
/** Spoken lines: at most this many decoded at once; one that loads later than LINE_LATE s is not said. */
const LINE_CACHE = 40;
const LINE_LATE = 1.5;

/**
 * The sounds of a frame's race events, loudest priority first, at most `max`. An event belongs to
 * a human when the human did it or suffered it; overtakes are personal, so only the human's own.
 */
export function cuesFor(events: RaceEvent[], humanSlots: number[], data: AudioData = AUDIO, max = data.maxVoices): Cue[] {
  const pans = viewPans(Math.max(1, humanSlots.length));
  const cues: Cue[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    const own = humanSlots.indexOf(e.slot);
    const other = e.other !== undefined ? humanSlots.indexOf(e.other) : -1;
    const who = own >= 0 ? own : other;
    if (who < 0 && !AI_HEARD.has(e.type)) continue;
    if (who < 0 && (e.type === 'overtake' || e.type === 'overtaken')) continue;
    if (own < 0 && (e.type === 'overtake' || e.type === 'overtaken' || e.type === 'pickup' || e.type === 'finish')) continue;
    const key = e.type === 'fire' && e.item && data.sounds[`fire:${e.item}`] ? `fire:${e.item}` : e.type;
    const recipe = data.sounds[key];
    if (!recipe) continue;
    // The same sound twice in one frame for the same player is one sound.
    const id = `${key}/${who}`;
    if (seen.has(id)) continue;
    seen.add(id);
    cues.push({ sound: key, gain: who >= 0 ? 1 : data.aiEventGain, pan: who >= 0 ? (pans[who] ?? 0) : 0, priority: recipe.priority + (who >= 0 ? 0.5 : 0) });
  }
  return cues.sort((a, b) => b.priority - a.priority).slice(0, max);
}

/** Engine voice settings for a racer this frame. */
export function engineTone(r: Racer, race: RaceState, data: AudioData = AUDIO): { freq: number; filter: number; gain: number } {
  const fam = data.engines[data.engineOf[r.character.id] ?? 'classic'] ?? (Object.values(data.engines)[0] as EngineFamily);
  // Share of the racer's own top speed (vehicle and character), not of the absolute one.
  const pct = Math.max(0, r.speed / maxSpeedOf(r));
  const rpm = engineRpm(pct, race.countdown > 0, !!r.stun, climbOf(segmentAt(race.track, r.distance), race.track.def.segmentLength), r.gas ?? 1);
  return { freq: fam.base * (1 + rpm * fam.range), filter: fam.filter * (0.6 + rpm), gain: fam.gain * (r.finished ? 0.5 : 0.6 + 0.4 * rpm) };
}

// ---------------------------------------------------------------- Web Audio

interface EngineVoice {
  /** Pulse of the volume (the engine's putt-putt) and its depth. */
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  /** Random phases of the slow pitch wander, and the last speed (throttle on or off). */
  phase: number;
  lastSpeed: number;
  osc: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

class Audio {
  private ctx: AudioContext | null = null;
  private sfx: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engines: EngineVoice[] = [];
  private opponent: EngineVoice | null = null;
  private active = 0;
  private volumes = { music: 0.8, sfx: 0.8 };
  /** Decoded recordings by path; null while loading or when the file could not be read. */
  private readonly buffers = new Map<string, AudioBuffer | null>();
  /** Spoken lines loaded, oldest first: only the last LINE_CACHE stay decoded (memory of the Pi). */
  private readonly lineOrder: string[] = [];
  /** Spoken lines on (options, D354; off by default). */
  voicesOn = false;
  /** The line being spoken: a new one cuts it. */
  private speaking: AudioBufferSourceNode | null = null;
  /** The piece wanted now (kept before the audio opens) and the one playing. */
  private wanted = '';
  private playing: { id: string; stop: () => void } | null = null;
  /** When each human's driver last made their noise (not on every knock). */
  private voiceAt: number[] = [];

  constructor() {
    if (typeof window === 'undefined') return;
    const open = () => {
      this.start();
      if (this.ctx?.state === 'running') {
        window.removeEventListener('keydown', open);
        window.removeEventListener('pointerdown', open);
      }
    };
    window.addEventListener('keydown', open);
    window.addEventListener('pointerdown', open);
    // Where the browser lets a page play without a gesture (the Pi's kiosk has the autoplay flag) the audio
    // opens at once; elsewhere a key, a click or a gamepad button (wake) opens it. On the Pi only gamepads
    // are used: before this the audio never opened there (play-test 21/12).
    this.start();
  }

  /** Opens or resumes the audio; called on every gamepad press (gamepads give no keydown). */
  wake(): void {
    if (this.ctx?.state === 'running') return;
    this.start();
  }

  private start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const master = ctx.createDynamicsCompressor();
    master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfx.connect(master);
    this.musicBus.connect(master);
    this.setVolumes(this.volumes.music, this.volumes.sfx);
    const n = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // The effects' recordings load now (short); each piece of music when it is first needed.
    for (const r of Object.values(AUDIO.sounds)) if (r.file) void this.load(r.file);
    this.applyMusic();
  }

  /** Loads and decodes a recording once; null if it is missing or unreadable (the synthesis stays). */
  private async load(file: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (this.buffers.has(file)) return this.buffers.get(file) ?? null;
    this.buffers.set(file, null);
    try {
      const res = await fetch(`./${file}`);
      if (!res.ok) throw new Error(`${res.status}`);
      const data = await res.arrayBuffer();
      // The callback form: Safari before 14.1 has no promise from decodeAudioData.
      const buf = await new Promise<AudioBuffer>((ok, ko) => void ctx.decodeAudioData(data, ok, ko));
      this.buffers.set(file, buf);
      return buf;
    } catch (err) {
      console.warn(`audio: ${file} not loaded`, err);
      return null;
    }
  }

  /** The music of the moment: fades the old piece out and the new one in; the same piece goes on. */
  music(id: string): void {
    this.wanted = id;
    this.applyMusic();
  }

  private applyMusic(): void {
    const ctx = this.ctx;
    if (!ctx || this.playing?.id === this.wanted) return;
    this.playing?.stop();
    this.playing = null;
    const id = this.wanted;
    const piece = AUDIO.music[id];
    if (!piece) return;
    // Without a recording, Code's chiptune of the same name (data/music.json, D334).
    const song = MUSIC.songs[id];
    if (!piece.file) {
      if (!song) return;
      const player = new SongPlayer(ctx, this.musicBus!, this.noise!, song, piece.gain ?? 1);
      this.playing = { id, stop: () => player.stop() };
      return;
    }
    void this.load(piece.file).then((buf) => {
      if (!buf || this.wanted !== id || this.playing || !this.ctx) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = piece.loop !== false;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(piece.gain ?? 1, this.ctx.currentTime, 0.3);
      src.connect(gain);
      gain.connect(this.musicBus!);
      src.start();
      this.playing = {
        id,
        stop: () => {
          const now = this.ctx!.currentTime;
          gain.gain.setTargetAtTime(0, now, 0.25);
          src.stop(now + 1.5);
        },
      };
    });
  }

  /** Volumes 0..1 from the options (saved). */
  setVolumes(music: number, sfx: number): void {
    this.volumes = { music, sfx };
    if (!this.ctx) return;
    this.musicBus!.gain.value = music * music;
    this.sfx!.gain.value = sfx * sfx;
  }

  /** Plays a recipe of data/audio.json now. */
  play(sound: string, gain = 1, pan = 0): void {
    const ctx = this.ctx;
    const recipe = AUDIO.sounds[sound];
    if (!ctx || ctx.state !== 'running' || !recipe || this.active >= AUDIO.maxVoices + 4) return;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.sfx!);
    // Never twice the same: a little higher or lower, a little louder or softer.
    const V = AUDIO.variation;
    const rate = 1 + (Math.random() * 2 - 1) * V.pitch;
    gain *= 1 + (Math.random() * 2 - 1) * V.gain;
    const t0 = ctx.currentTime + 0.005;
    let end = t0;
    const recorded = recipe.file ? this.buffers.get(recipe.file) : null;
    if (recorded) {
      const b = ctx.createBufferSource();
      b.buffer = recorded;
      b.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = gain * (recipe.gain ?? 1);
      b.connect(g);
      g.connect(out);
      b.start(t0);
      end = t0 + recorded.duration / rate;
    }
    for (const l of recorded ? [] : recipe.layers) {
      const start = t0 + (l.delay ?? 0);
      const stop = start + l.dur;
      end = Math.max(end, stop);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(l.gain * gain, start + Math.min(0.01, l.dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, stop);
      let src: AudioScheduledSourceNode;
      if (l.wave === 'noise') {
        const b = ctx.createBufferSource();
        b.buffer = this.noise;
        b.loop = true;
        src = b;
      } else {
        const o = ctx.createOscillator();
        o.type = l.wave;
        o.frequency.setValueAtTime((l.f0 ?? 440) * rate, start);
        o.frequency.exponentialRampToValueAtTime(Math.max(1, (l.f1 ?? l.f0 ?? 440) * rate), stop);
        src = o;
      }
      let node: AudioNode = src;
      if (l.filter) {
        const f = ctx.createBiquadFilter();
        f.type = l.filter.type;
        f.frequency.value = l.filter.freq * rate;
        node.connect(f);
        node = f;
      }
      if (l.vib && src instanceof OscillatorNode) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = l.vib.rate;
        const depth = ctx.createGain();
        depth.gain.value = l.vib.depth;
        lfo.connect(depth);
        depth.connect(src.detune);
        lfo.start(start);
        lfo.stop(stop + 0.02);
      }
      node.connect(g);
      g.connect(out);
      src.start(start);
      src.stop(stop + 0.02);
    }
    this.active++;
    window.setTimeout(() => {
      this.active--;
      out.disconnect();
    }, (end - ctx.currentTime) * 1000 + 60);
  }

  private engineVoice(wave: OscillatorType): EngineVoice | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    osc.type = wave;
    sub.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(this.sfx!);
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0;
    lfo.connect(lfoDepth);
    lfoDepth.connect(gain.gain);
    osc.start();
    sub.start();
    lfo.start();
    return { lfo, lfoDepth, phase: Math.random() * 100, lastSpeed: 0, osc, sub, filter, gain, pan };
  }

  private tune(v: EngineVoice, tone: { freq: number; filter: number; gain: number }, gain: number, pan: number, speed = 0): void {
    const t = this.ctx!.currentTime;
    const V = AUDIO.variation;
    // Slow wander of the pitch, so the drone is never the same note for long.
    const wander = 1 + V.engineWander * (Math.sin(t * 0.9 + v.phase) + 0.5 * Math.sin(t * 2.3 + v.phase * 1.7));
    // Off the throttle (speed falling) the engine goes quieter.
    const throttle = speed >= v.lastSpeed - 1 ? 1 : V.offThrottle;
    v.lastSpeed = speed;
    const level = tone.gain * gain * throttle;
    v.osc.frequency.setTargetAtTime(tone.freq * wander, t, 0.04);
    v.sub.frequency.setTargetAtTime((tone.freq * wander) / 2, t, 0.04);
    v.filter.frequency.setTargetAtTime(tone.filter, t, 0.05);
    v.gain.gain.setTargetAtTime(level, t, 0.08);
    // The putt-putt follows the engine: a few pulses a second idling, faster at high revs.
    v.lfo.frequency.setTargetAtTime(tone.freq / 6, t, 0.1);
    v.lfoDepth.gain.setTargetAtTime(level * V.enginePutt, t, 0.08);
    v.pan.pan.value = pan;
  }

  /** The driver's own noise (audio spec, "Vocalizzi"): bray, whinny, crow, laugh… */
  voice(subject: string, gain = 1, pan = 0): void {
    if (AUDIO.sounds[`voice:${subject}`]) this.play(`voice:${subject}`, gain, pan);
  }

  /**
   * A driver's spoken line (D354), when it has a recording made from these words: heard over the effects,
   * cutting the line before it; dropped if it takes more than LINE_LATE seconds to load. True when the
   * line has a recording (the caller then leaves out the driver's noise, not to talk over it).
   */
  line(subject: string, situation: string, text: string, pan = 0): boolean {
    const file = this.voicesOn ? voiceFile(subject, situation, text) : null;
    if (!file) return false;
    if (!this.ctx) return true;
    const asked = this.ctx.currentTime;
    void this.loadLine(file).then((buf) => {
      const ctx = this.ctx;
      if (!buf || !ctx || ctx.state !== 'running' || ctx.currentTime - asked > LINE_LATE) return;
      try {
        this.speaking?.stop();
      } catch {
        // already ended
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = AUDIO.voiceLineGain ?? 1;
      const out = ctx.createStereoPanner();
      out.pan.value = pan;
      src.connect(gain);
      gain.connect(out);
      out.connect(this.sfx!);
      src.start();
      this.speaking = src;
      src.onended = () => {
        if (this.speaking === src) this.speaking = null;
      };
    });
    return true;
  }

  /** Loads the recorded lines of these drivers ahead (the players' drivers, before a race). */
  preloadLines(subjects: string[]): void {
    if (!this.voicesOn) return;
    for (const s of subjects) for (const f of voiceFiles(s)) void this.loadLine(f);
  }

  private async loadLine(file: string): Promise<AudioBuffer | null> {
    const buf = await this.load(file);
    const i = this.lineOrder.indexOf(file);
    if (i >= 0) this.lineOrder.splice(i, 1);
    this.lineOrder.push(file);
    while (this.lineOrder.length > LINE_CACHE) this.buffers.delete(this.lineOrder.shift()!);
    return buf;
  }

  /** One frame of a race: engines of the humans and of the nearest opponent, then the events. */
  race(race: RaceState, events: RaceEvent[], paused: boolean): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const humans = race.racers.filter((r) => r.human);
    const pans = viewPans(humans.length);
    const share = 1 / Math.sqrt(humans.length);
    humans.forEach((r, i) => {
      const fam = AUDIO.engines[AUDIO.engineOf[r.character.id] ?? 'classic'];
      this.engines[i] ??= this.engineVoice(fam?.wave ?? 'sawtooth')!;
      this.tune(this.engines[i]!, engineTone(r, race), paused ? 0 : share, pans[i] ?? 0, r.speed);
    });
    // The opponent nearest to any human, quieter as it gets further.
    let best: Racer | null = null;
    let gap = AUDIO.opponentEngine.range;
    for (const ai of race.racers) {
      if (ai.human) continue;
      for (const h of humans) {
        const d = Math.abs(ai.distance - h.distance);
        if (d < gap) {
          gap = d;
          best = ai;
        }
      }
    }
    this.opponent ??= this.engineVoice('sawtooth');
    if (this.opponent) {
      const near = best ? 1 - gap / AUDIO.opponentEngine.range : 0;
      this.tune(this.opponent, best ? engineTone(best, race) : { freq: 50, filter: 300, gain: 0 }, paused ? 0 : near * AUDIO.opponentEngine.gain, 0, best?.speed ?? 0);
    }
    if (paused) return;
    for (const c of cuesFor(events, humans.map((r) => r.slot))) this.play(c.sound, c.gain, c.pan);
    // A human driver hit, flipped or blown up complains, at most every few seconds.
    const now = this.ctx.currentTime;
    for (const e of events) {
      if (e.type !== 'hit' && e.type !== 'flip' && e.type !== 'boom') continue;
      const i = humans.findIndex((r) => r.slot === e.slot);
      if (i < 0 || now - (this.voiceAt[i] ?? -99) < VOICE_GAP) continue;
      this.voiceAt[i] = now;
      this.voice(humans[i]!.character.subject, 0.9, pans[i] ?? 0);
    }
  }

  /** Silences and frees the engines (end of the race screen). */
  stopEngines(): void {
    for (const v of [...this.engines, this.opponent]) {
      if (!v) continue;
      v.osc.stop();
      v.sub.stop();
      v.lfo.stop();
      v.pan.disconnect();
    }
    this.engines = [];
    this.opponent = null;
  }
}

export const audio = new Audio();
