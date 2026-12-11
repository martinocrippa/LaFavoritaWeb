// Light movements on the layers of an SVG (art/anim/lf_anim.json, Design): each track moves one group.
// Pure: given the time, the value of a track. The rig (rig.ts) applies the values to the layers.

import animJson from '../../art/anim/lf_anim.json' with { type: 'json' };

/** x = tx and scale = uniform scale, as Design writes them in race_sky (INT-060). */
export type AnimProp = 'ty' | 'tx' | 'x' | 'rot' | 'sy' | 'scale' | 'opacity';

export interface AnimTrack {
  /** Group id in the SVG; '@root' = the whole drawing except its shadow. */
  target: string;
  prop: AnimProp;
  /** sine = continuous swing; pulse = short event every `every` seconds, values in `keys`. */
  wave: 'sine' | 'pulse' | string;
  amp?: number;
  period?: number;
  phase?: number;
  every?: number;
  duration?: number;
  keys?: number[];
  /** Pivot in fractions of the group's box. */
  origin?: number[];
}

/** Something that appears now and then on a drawing (a smoke puff, an engine word), at an anchor. */
export interface AnimEvent {
  type: 'fx' | 'text' | string;
  asset?: string;
  every: number;
  jitter?: number;
  /** Anchor name, in the clip's `anchors` for the drawing. */
  at: string;
  /** fx: [start, end] width in logical pixels; text: font size. */
  size?: number | number[];
  rise?: number;
  drift?: number[];
  life: number;
  fade?: boolean;
  offset?: number[];
  color?: string;
  stroke?: string;
  pop?: number;
  rot?: number[];
}

export interface AnimClip {
  appliesTo: string;
  tracks: AnimTrack[];
  events?: AnimEvent[];
  /** Words of the text events per drawing id ('default' for the others). */
  sounds?: Record<string, string[]>;
  /** Anchor points per drawing id, in fractions of the drawing. */
  anchors?: Record<string, Record<string, number[]>>;
  /** Movement across the screen done by the code (menu_hen, INT-048): fractions of the width, px/s. */
  path?: { type: string; from: number; to: number; speed: number; pauseEvery: number[]; pause: number[]; flipAtEnds?: boolean };
}

export const CLIPS = animJson.clips as unknown as Record<string, AnimClip>;

/** Value of a property at rest: 1 for scales, 0 for offsets and rotations; opacity keeps the drawing's. */
export function restValue(prop: AnimProp, baseOpacity = 1): number {
  return prop === 'sy' || prop === 'scale' ? 1 : prop === 'opacity' ? baseOpacity : 0;
}

/**
 * Value of `tr` at time t (seconds). `offset` shifts the pulses so that the drawings on screen do
 * not all blink together. Rotations are in degrees, offsets in SVG units.
 */
export function trackValue(tr: AnimTrack, t: number, offset = 0, baseOpacity = 1): number {
  const rest = restValue(tr.prop, baseOpacity);
  if (tr.wave === 'sine' && tr.keys?.length && tr.every) {
    // Smooth swing through the keys once every `every` seconds (race_sky, INT-060).
    const keys = tr.keys;
    if (keys.length === 1) return keys[0] as number;
    const p = ((((t / tr.every + (tr.phase ?? 0)) % 1) + 1) % 1) * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(p));
    const f = (1 - Math.cos(Math.PI * (p - i))) / 2;
    const a = keys[i] as number;
    return a + ((keys[i + 1] as number) - a) * f;
  }
  if (tr.wave === 'saw' && tr.keys?.length && tr.every) {
    // Straight through the keys once every `every` seconds, then again from the first: falling snow (D314).
    const keys = tr.keys;
    if (keys.length === 1) return keys[0] as number;
    const p = ((((t / tr.every + (tr.phase ?? 0)) % 1) + 1) % 1) * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(p));
    const a = keys[i] as number;
    return a + ((keys[i + 1] as number) - a) * (p - i);
  }
  if (tr.wave === 'sine') {
    const s = Math.sin(2 * Math.PI * (t / (tr.period || 1) + (tr.phase ?? 0))) * (tr.amp ?? 0);
    return tr.prop === 'sy' ? 1 + s : tr.prop === 'opacity' ? rest + s : s;
  }
  if (tr.wave === 'pulse') {
    const every = tr.every || 1;
    const duration = Math.min(tr.duration ?? 0.3, every);
    const local = (((t + offset) % every) + every) % every;
    const keys = tr.keys ?? [];
    if (local >= duration || keys.length === 0) return rest;
    if (keys.length === 1) return keys[0] as number;
    const p = (local / duration) * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(p));
    const a = keys[i] as number;
    const b = keys[i + 1] as number;
    return a + (b - a) * (p - i);
  }
  // Waves driven by the race (speed, steer) are applied elsewhere.
  return rest;
}

/** The tracks of a clip whose target is in `ids` (the groups a drawing has), plus '@root'. */
export function tracksFor(clip: string, ids: ReadonlySet<string>): AnimTrack[] {
  return (CLIPS[clip]?.tracks ?? []).filter((t) => t.target === '@root' || ids.has(t.target));
}
