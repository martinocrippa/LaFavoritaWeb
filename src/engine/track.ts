// Track built from data (data/tracks/<id>.json): a list of road segments, each with a curve
// and a start/end height, in the classic arcade pseudo-3D way. Migrated from prototype/js/track.js;
// same shape and same result for T02, but driven by data instead of code. Pure: no rendering.

export interface SectionDef {
  enter: number;
  hold: number;
  leave: number;
  curve: number;
  /** Height change in segment lengths, or "close" to come back to the starting height. */
  height: number | 'close';
}

export interface BandColors {
  road: string;
  grass: string;
  rumble: string;
  lane: string | null;
}

export interface PropDef {
  segment: number;
  asset: string;
  /** Lateral position in road half-widths: ±1 is the road edge. */
  offset: number;
  /** World height of the sprite. */
  height: number;
  mirrorRight?: boolean;
  /** Writing on a place sign when it is not the asset's own (data/texts.json → signs): T11 has three towns. */
  text?: string;
}

export interface PickupDef {
  segment: number;
  offset: number;
  kind: 'weapon' | 'repair' | 'fuel';
}

export interface TrackDef {
  id: string;
  segmentLength: number;
  roadHalfWidth: number;
  rumbleLength: number;
  laps: number;
  /** Top speed factor of this track (D265): some tracks faster or slower than their group. Default 1. */
  speedScale?: number;
  surface: string;
  /** Terrain beside the road, for the off-road spray (INT-025). Default dust. */
  verge?: 'dust' | 'grass' | 'mud' | 'snow' | 'water' | 'sand' | 'gravel';
  sections: SectionDef[];
  startSegments: number[];
  /** Point-to-point race (D314, author 11/12): the finish line segment. The start moves back from it by
   *  laps × legSegments, so harder difficulties start further back and race longer (like more laps). */
  finish?: number;
  /** Segments of one "lap" of a point-to-point race. */
  legSegments?: number;
  /** Where a river crosses under the road (author 11/12, D269): segments [from, to) with the grass painted
   *  as water (palette.water), edge to edge, instead of puddles by the verge. */
  water?: [number, number][];
  /** Stretches with another road surface than `surface` (D314: sand on the beach, wood on the pier):
   *  [from, to, surface], segments [from, to). */
  surfaces?: [number, number, string][];
  /** marks: colours of the things on the ground off the road (D263); default by verge in data/render.json. */
  palette: { light: BandColors; dark: BandColors; start: BandColors; sky: string[]; ground: string; marks?: string[]; water?: string[] };
  backgrounds: { sky?: string; far?: string; mid?: string; near?: string };
  solidProps: string[];
  props: PropDef[];
  pickups: PickupDef[];
  /** Speed pads [segment, x] when placed by hand; otherwise put on the straights by the race (author 11/12). */
  boosts?: [number, number][];
}

export type Band = 'light' | 'dark' | 'start';

export interface Segment {
  index: number;
  curve: number;
  /** World z and height at the near (1) and far (2) edge. */
  z1: number;
  z2: number;
  y1: number;
  y2: number;
  band: Band;
  /** A river crosses here (TrackDef.water). */
  water?: boolean;
  /** Road surface when not the track's (TrackDef.surfaces). */
  surface?: string;
  props: PropDef[];
}

export interface Track {
  def: TrackDef;
  segments: Segment[];
  /** Total length of one lap in world units. */
  length: number;
}

const ease = (a: number, b: number, p: number) => a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5);

export function buildTrack(def: TrackDef): Track {
  const L = def.segmentLength;
  const segments: Segment[] = [];
  let lastY = 0;

  const add = (curve: number, y: number) => {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      z1: n * L,
      z2: (n + 1) * L,
      y1: lastY,
      y2: y,
      band: Math.floor(n / def.rumbleLength) % 2 ? 'dark' : 'light',
      props: [],
    });
    lastY = y;
  };

  for (const s of def.sections) {
    const startY = lastY;
    const dh = s.height === 'close' ? -lastY / L : s.height;
    const endY = startY + dh * L;
    const total = s.enter + s.hold + s.leave;
    for (let i = 0; i < s.enter; i++) add(ease(0, s.curve, i / s.enter), ease(startY, endY, i / total));
    for (let i = 0; i < s.hold; i++) add(s.curve, ease(startY, endY, (s.enter + i) / total));
    for (let i = 0; i < s.leave; i++) add(ease(s.curve, 0, i / s.leave), ease(startY, endY, (s.enter + s.hold + i) / total));
  }
  if (segments.length === 0) throw new Error(`track ${def.id}: no segments`);

  for (const i of def.startSegments) {
    const seg = segments[i];
    if (seg) seg.band = 'start';
  }
  for (const [a, b, name] of def.surfaces ?? []) for (let i = a; i < b; i++) if (segments[i]) (segments[i] as Segment).surface = name;
  for (const [a, b] of def.water ?? []) for (let i = a; i < b; i++) if (segments[i]) (segments[i] as Segment).water = true;
  for (const p of def.props) {
    const seg = segments[p.segment];
    if (!seg) throw new Error(`track ${def.id}: prop ${p.asset} on missing segment ${p.segment}`);
    seg.props.push(p);
  }
  return { def, segments, length: segments.length * L };
}

/** Wraps a world z into [0, length). */
export function wrapZ(track: Track, z: number): number {
  const l = track.length;
  return ((z % l) + l) % l;
}

/** How hard the road climbs on a segment: 0 flat or downhill, 1 at slope `full` and steeper (D269). */
export function climbOf(seg: { y1: number; y2: number }, segmentLength: number, full = 0.5): number {
  return Math.max(0, Math.min(1, (seg.y2 - seg.y1) / segmentLength / full));
}

/** Segments that a point-to-point track keeps after its finish line, so the road ahead never ends on screen. */
export const LINEAR_RUNOUT = 200;

/** Length of one lap in world units: the loop, or one leg of a point-to-point race. */
export function lapLength(track: Track): number {
  return track.def.finish !== undefined ? (track.def.legSegments ?? 1000) * track.def.segmentLength : track.length;
}

/** Start line segment of a point-to-point race of `laps` legs (0 on a circuit). */
export function startSegmentOf(track: Track, laps: number): number {
  const d = track.def;
  return d.finish === undefined ? 0 : d.finish - laps * (d.legSegments ?? 1000);
}

/** Road surface under a segment: its own stretch, else the track's. */
export function surfaceOf(track: Track, seg: Segment): string {
  return seg.surface ?? track.def.surface;
}

export function segmentAt(track: Track, z: number): Segment {
  const i = Math.floor(wrapZ(track, z) / track.def.segmentLength) % track.segments.length;
  return track.segments[i] as Segment;
}

/** Road height at world z, interpolated inside the segment. */
export function heightAt(track: Track, z: number): number {
  const seg = segmentAt(track, z);
  const p = (wrapZ(track, z) - seg.z1) / track.def.segmentLength;
  return seg.y1 + (seg.y2 - seg.y1) * p;
}

/** Problems that would make the track unplayable; empty means valid. */
export function validateTrack(track: Track): string[] {
  const errors: string[] = [];
  const { def, segments } = track;
  const last = segments[segments.length - 1] as Segment;
  if (def.finish !== undefined) {
    if (def.finish + LINEAR_RUNOUT > segments.length) errors.push(`${def.id}: finish at ${def.finish} leaves less than ${LINEAR_RUNOUT} segments after it`);
  } else if (Math.abs(last.y2) > 1e-6 && def.sections.at(-1)?.height !== 'close') {
    // A circuit must come back to its starting height to loop without a step.
    errors.push(`${def.id}: road ends at height ${last.y2.toFixed(1)}, not 0`);
  }
  for (const p of def.pickups) {
    if (p.segment < 0 || p.segment >= segments.length) errors.push(`${def.id}: pickup on missing segment ${p.segment}`);
    if (Math.abs(p.offset) > 1) errors.push(`${def.id}: pickup at segment ${p.segment} is off the road`);
  }
  for (const p of def.props) {
    if (def.solidProps.includes(p.asset) && Math.abs(p.offset) < 1) errors.push(`${def.id}: solid prop ${p.asset} on the road at ${p.segment}`);
  }
  if (def.laps < 1) errors.push(`${def.id}: laps must be >= 1`);
  return errors;
}
