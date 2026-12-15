// SVG → texture at the size the game actually needs (INT-011/INT-015): sprites are rasterised once
// at world scale, then drawn into the low-resolution world target. This keeps texture memory small,
// which matters on the Pi (ORSI!'s recurring problem).
// World art is rasterised without antialiasing (shape-rendering="crispEdges", as in Design's preview
// art/review.html); HUD art is rasterised smooth at screen resolution (INT-011: HUD and text crisp).
// Fallback during development: a missing asset becomes a visible placeholder, never a crash (INT-006).

import { Texture } from 'pixi.js';
import type { Manifest } from '../assets/manifest.ts';
import { trackValue, type AnimTrack } from './anim-tracks.ts';
import { loadBakedIndex, type BakedIndex, type BakedRig, type RigSpec } from './baked.ts';

/** Receives what the store rasterises live: the build's bake page (tools/bake) keeps it as PNG files. */
export interface BakeRecorder {
  tex(key: string, canvas: HTMLCanvasElement): void;
  rig(key: string, spec: RigSpec, canvases: HTMLCanvasElement[]): void;
}

export interface RasterOptions {
  /** No antialiasing in the SVG rasterisation (world art). Default true. */
  crisp?: boolean;
  /** Texture sampling when drawn at another size. Default 'linear'. */
  filter?: 'nearest' | 'linear';
  /** Widens the drawing's frame by this many SVG units on the left and right: shows parts drawn past the
   *  viewBox (vehicle bars in the turn views, INT-030). The centre and the height stay the same. */
  padX?: number;
  /** Groups drawn hidden (opacity 0) to switch on, by id: the start light's lamps (INT-031). */
  show?: string[];
  /** Groups to hide (opacity 0), by id: the rain phases of the cloud weapon (author 11/12). */
  hide?: string[];
  /** Groups kept where the straight view has them, by id: their own move is dropped. Baldo's header stays
   *  still while the combine turns (author 11/12). */
  still?: string[];
  /** Text written over the drawing inside box (normalised [x, y, w, h]), fitted and centred (INT-060). */
  label?: { text: string; box: number[]; color: string; font: string };
  /** Tread of the wheels and tracks seen from behind moved up by this share of a line step (0..1):
   *  a few phases in turn make the wheels roll (author 11/12). */
  roll?: number;
  /** Degrees to turn every group with a data-pivot around it: the frames of a spinning part, such as the
   *  mill wheel of T05 (D314). */
  turn?: number;
  /** Colour for the parts marked data-tint="vehicle" (the HUD gauges in the vehicle's colour, INT-108). */
  tint?: string;
  /** The drawing's named groups moved as Design's tracks say at time t (the drivers' ears, hair, clothes
   *  and hat in the race, INT-114(2)): one frame of the movement. */
  pose?: { tracks: AnimTrack[]; t: number };
}

export class TextureStore {
  private readonly cache = new Map<string, Promise<Texture>>();
  private readonly svgs = new Map<string, Promise<string>>();
  readonly missing: string[] = [];
  private readonly manifest: Manifest;
  private readonly ids: Set<string>;
  private readonly base: string;
  /** Bytes of RGBA texture memory allocated (for the Pi budget). */
  bytes = 0;
  /** Art baked by the build (COD-014), or null: everything is rasterised live. */
  private readonly baked: BakedIndex | null;
  /** Keys asked for that were not baked, each once (checked by the bake run, tools/bake.ts). */
  readonly unbaked = new Set<string>();
  /** Set by the bake page: gets every texture and rig rasterised live. */
  recorder: BakeRecorder | null = null;

  constructor(manifest: Manifest, base: string, baked: BakedIndex | null = null) {
    this.manifest = manifest;
    this.ids = new Set(manifest.assets.map((a) => a.id));
    this.base = base;
    this.baked = baked;
  }

  /** `baked`: use the build's baked art if there is one (the published game; development draws live). */
  static async load(base = './', baked = false): Promise<TextureStore> {
    const [res, index] = await Promise.all([fetch(`${base}art/manifest.json`), baked ? loadBakedIndex(base) : Promise.resolve(null)]);
    if (!res.ok) throw new Error(`art/manifest.json: HTTP ${res.status}`);
    return new TextureStore((await res.json()) as Manifest, base, index);
  }

  /** The baked layers of a rig, or null (then it is rasterised live). */
  bakedRig(key: string): BakedRig | null {
    if (!this.baked) return null;
    const r = this.baked.rigs[key];
    if (!r) this.unbaked.add(`rig ${key}`);
    return r ?? null;
  }

  /** URL of a baked file. */
  bakedUrl(path: string): string {
    return `${this.base}${path}`;
  }

  get data(): Manifest {
    return this.manifest;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  entry(id: string) {
    return this.manifest.assets.find((a) => a.id === id);
  }

  /** Rasterises `id` to fit within maxWidth×maxHeight, keeping its aspect. */
  rasterize(id: string, maxWidth: number, maxHeight: number, opts: RasterOptions = {}): Promise<Texture> {
    const crisp = opts.crisp ?? true;
    const filter = opts.filter ?? 'linear';
    const padX = opts.padX ?? 0;
    // Hidden groups travel with the shown ones, marked '!' (one list for the key and the drawing).
    const show = [...(opts.show ?? []), ...(opts.hide ?? []).map((g) => `!${g}`), ...(opts.still ?? []).map((g) => `=${g}`)];
    const key = `${id}@${Math.round(maxWidth)}x${Math.round(maxHeight)}${crisp ? 'c' : 's'}${filter[0]}p${padX}${show.length ? '+' + show.join('+') : ''}${opts.label ? '#' + opts.label.text : ''}${opts.roll ? 'r' + opts.roll.toFixed(3) : ''}${opts.turn ? 't' + opts.turn.toFixed(2) : ''}${opts.tint ? '~' + opts.tint : ''}${opts.pose ? '@' + opts.pose.t.toFixed(3) : ''}`;
    let hit = this.cache.get(key);
    if (!hit && this.baked) {
      const file = this.baked.tex[key];
      if (file) {
        hit = loadImage(this.bakedUrl(file)).then(
          (img) => {
            const tex = Texture.from(img);
            tex.source.scaleMode = filter;
            this.bytes += img.width * img.height * 4;
            return tex;
          },
          // A baked file that does not load: the drawing is rasterised as before.
          () => this.make(key, id, Math.max(1, Math.round(maxWidth)), Math.max(1, Math.round(maxHeight)), crisp, filter, padX, show, opts.label, opts.roll ?? 0, opts.turn ?? 0, opts.tint, opts.pose),
        );
        this.cache.set(key, hit);
      } else this.unbaked.add(key);
    }
    if (!hit) {
      hit = this.make(key, id, Math.max(1, Math.round(maxWidth)), Math.max(1, Math.round(maxHeight)), crisp, filter, padX, show, opts.label, opts.roll ?? 0, opts.turn ?? 0, opts.tint, opts.pose);
      this.cache.set(key, hit);
    }
    return hit;
  }

  private async make(
    key: string, id: string, maxWidth: number, maxHeight: number, crisp: boolean, filter: 'nearest' | 'linear', padX = 0, show: string[] = [],
    label?: RasterOptions['label'], roll = 0, turn = 0, tint?: string, pose?: RasterOptions['pose'],
  ): Promise<Texture> {
    const entry = this.entry(id);
    let canvas: HTMLCanvasElement;
    if (!entry) {
      this.missing.push(id);
      canvas = placeholder(maxWidth, maxHeight);
    } else {
      const ew = entry.width + 2 * padX;
      const k = Math.min(maxWidth / ew, maxHeight / entry.height);
      const w = Math.max(1, Math.round(ew * k));
      const h = Math.max(1, Math.round(entry.height * k));
      try {
        const img = await this.image(entry.path, crisp, padX, show, roll, turn, tint, pose);
        canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const g = canvas.getContext('2d')!;
        g.imageSmoothingEnabled = !crisp;
        g.drawImage(img, 0, 0, w, h);
        if (label) drawLabel(g, label, w, h);
        this.recorder?.tex(key, canvas);
      } catch (err) {
        this.missing.push(id);
        canvas = placeholder(w, h);
        // Not kept: the next screen that asks for this drawing tries again (on a phone the network comes back).
        this.cache.delete(key);
        console.warn(`placeholder for ${id}:`, err instanceof Error ? err.message : err);
      }
    }
    const tex = Texture.from(canvas);
    tex.source.scaleMode = filter;
    this.bytes += canvas.width * canvas.height * 4;
    return tex;
  }

  /** URL of the drawing `id`, or null if the asset is missing (the touch buttons, drawn by the page). */
  urlOf(id: string): string | null {
    const entry = this.entry(id);
    return entry ? `${this.base}${entry.path}` : null;
  }

  /** The SVG source of `id` (cached), or null if the asset is missing. */
  async svgText(id: string): Promise<string | null> {
    const entry = this.entry(id);
    if (!entry) return null;
    try {
      return await this.fetchText(`${this.base}${entry.path}`);
    } catch {
      return null;
    }
  }

  private fetchText(url: string): Promise<string> {
    let text = this.svgs.get(url);
    if (!text) {
      text = retry((n) => netSlot(() => fetch(n ? bust(url, n) : url).then((r) => {
        if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
        return r.text();
      })));
      // A drawing that could not be fetched is asked for again next time, not remembered as failed.
      text.catch(() => this.svgs.delete(url));
      this.svgs.set(url, text);
    }
    return text;
  }

  private async image(path: string, crisp: boolean, padX = 0, show: string[] = [], roll = 0, turn = 0, tint?: string, pose?: RasterOptions['pose']): Promise<HTMLImageElement> {
    let svg = await this.fetchText(`${this.base}${path}`);
    if (pose) svg = poseGroups(svg, pose.tracks, pose.t);
    if (tint) svg = tintMarked(svg, tint);
    if (roll) svg = rollTread(svg, roll);
    if (turn) svg = turnPivots(svg, turn);
    if (crisp) svg = svg.replace('<svg ', '<svg shape-rendering="crispEdges" ');
    if (padX) svg = widenFrame(svg, padX);
    for (const id of show) {
      svg = id.startsWith('!') ? hideGroup(svg, id.slice(1)) : id.startsWith('=') ? stillGroup(svg, id.slice(1)) : showGroup(svg, id);
    }
    const blob = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      return await loadImage(blob);
    } finally {
      URL.revokeObjectURL(blob);
    }
  }
}

/** Paints the fill and stroke of every element marked data-tint="vehicle" with `color`. */
export function tintMarked(svg: string, color: string): string {
  return svg.replace(/<[a-z]+\b[^>]*data-tint="vehicle"[^>]*>/g, (tag) =>
    tag.replace(/\b(fill|stroke)="#[0-9A-Fa-f]{3,8}"/g, (_m, attr: string) => `${attr}="${color}"`));
}

/** Turns every group with data-pivot="x y" by `deg` degrees around that point. */
export function turnPivots(svg: string, deg: number): string {
  return svg.replace(/<g\b([^>]*?)\sdata-pivot="([-\d.]+)[\s,]+([-\d.]+)"([^>]*)>/g, (_m, a: string, x: string, y: string, b: string) =>
    `<g${a} data-pivot="${x} ${y}"${b} transform="rotate(${deg} ${x} ${y})">`);
}

/** Moves the root viewBox and width out by padX units on each side. */
export function widenFrame(svg: string, padX: number): string {
  const open = svg.indexOf('<svg');
  const end = svg.indexOf('>', open);
  if (open < 0 || end < 0) return svg;
  let tag = svg.slice(open, end);
  tag = tag.replace(/viewBox="([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)"/, (_m, x, y, w, h) => `viewBox="${Number(x) - padX} ${y} ${Number(w) + 2 * padX} ${h}"`);
  tag = tag.replace(/\swidth="([\d.]+)"/, (_m, w) => ` width="${Number(w) + 2 * padX}"`);
  return svg.slice(0, open) + tag + svg.slice(end);
}

/**
 * Moves the tread of every wheel or track group (data-layer wheel/track: a rect, then horizontal tread
 * lines) up by `roll` of the line step, clipped to the rect, with a copy one step below so no gap opens.
 * Seen from behind, the back of a rolling tyre goes up.
 */
export function rollTread(svg: string, roll: number): string {
  let out = '';
  let from = 0;
  let n = 0;
  const open = /<g\b[^>]*data-layer="(?:wheel|track)[^"]*"[^>]*>/g;
  for (let m = open.exec(svg); m; m = open.exec(svg)) {
    const start = m.index + m[0].length;
    // Matching </g>, nested groups included.
    let depth = 1;
    const tag = /<g\b[^>]*?(\/?)>|<\/g>/g;
    tag.lastIndex = start;
    let end = -1;
    for (let t = tag.exec(svg); t; t = tag.exec(svg)) {
      if (t[0] === '</g>') depth--;
      else if (t[1] !== '/') depth++;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    if (end < 0) break;
    open.lastIndex = end;
    const body = svg.slice(start, end);
    // The tyre: the group's first shape (a rect from behind, a path in the garage view).
    const shape = /^\s*<(rect|path)\b[^>]*\/>/.exec(body);
    if (!shape) continue;
    const attr = (a: string) => new RegExp(`\\s${a}="([^"]*)"`).exec(shape[0])?.[1];
    const clip =
      shape[1] === 'rect'
        ? `<rect x="${attr('x')}" y="${attr('y')}" width="${attr('width')}" height="${attr('height')}"${attr('rx') ? ` rx="${attr('rx')}"` : ''}/>`
        : `<path d="${attr('d')}"/>`;
    // Only the tread rolls: the first parts after the tyre with no fill or a near-black one. The hub,
    // the rim and the tyre's side (coloured fills) stay where they are.
    const after = body.slice(shape.index + shape[0].length);
    const parts = topLevel(after);
    let cut = 0;
    while (cut < parts.length && treadLike(parts[cut] as string)) cut++;
    const rest = parts.slice(0, cut).join('');
    const still = parts.slice(cut).join('');
    if (!rest) continue;
    // Line step of the tread: the starting heights of its lines or bands, their usual gap.
    const ys = [...new Set([...rest.matchAll(/d="M\s*[-\d.]+[\s,]+([-\d.]+)/g), ...rest.matchAll(/M\s*[-\d.]+[\s,]+([-\d.]+)\s*h/g)].map((y) => Math.round(Number(y[1]))))].sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, k) => y - (ys[k] as number)).filter((d) => d >= 3);
    const step = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    if (!step) continue;
    const id = `lf-roll-${n++}`;
    const dy = -roll * step;
    out +=
      svg.slice(from, start) +
      shape[0] +
      `<clipPath id="${id}">${clip}</clipPath>` +
      `<g clip-path="url(#${id})"><g transform="translate(0 ${dy.toFixed(2)})">${rest}</g><g transform="translate(0 ${(dy + step).toFixed(2)})">${rest}</g></g>` +
      still;
    from = end;
  }
  return out + svg.slice(from);
}

/** The top-level elements of an SVG fragment, each with its own content (text between them kept). */
function topLevel(xml: string): string[] {
  const out: string[] = [];
  const tag = /<(\/?)([a-zA-Z]+)\b[^>]*?(\/?)>/g;
  let depth = 0;
  let from = 0;
  for (let t = tag.exec(xml); t; t = tag.exec(xml)) {
    if (t[1]) depth--;
    else if (!t[3]) depth++;
    if (depth === 0) {
      out.push(xml.slice(from, tag.lastIndex));
      from = tag.lastIndex;
    }
  }
  if (from < xml.length) out.push(xml.slice(from));
  return out;
}

/** A part of the tyre's tread: no fill anywhere in it, or near-black fills only. */
function treadLike(part: string): boolean {
  if (!/<[a-zA-Z]/.test(part)) return true;
  for (const m of part.matchAll(/fill="([^"]*)"/g)) {
    const c = /^#([0-9a-fA-F]{6})$/.exec(m[1] as string)?.[1];
    if (m[1] === 'none') continue;
    if (!c) return false;
    const max = Math.max(parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16));
    if (max > 0x30) return false;
  }
  return true;
}

/** Makes the group with this id visible: its opacity="0" becomes 1. */
export function showGroup(svg: string, id: string): string {
  return svg.replace(new RegExp(`(<g[^>]*\\sid="${id}"[^>]*?)\\sopacity="0"`), '$1 opacity="1"');
}

/**
 * Moves the named groups of a drawing as the tracks say at time t: rotation, vertical shift, vertical
 * stretch and opacity, around the origin of each group's own box (CSS transform-box). Tracks on the whole drawing
 * ('@…') and those driven by the race (steer) are left to the caller.
 */
export function poseGroups(svg: string, tracks: AnimTrack[], t: number): string {
  const by = new Map<string, AnimTrack[]>();
  for (const tr of tracks) if (!tr.target.startsWith('@') && tr.wave !== 'steer') by.set(tr.target, [...(by.get(tr.target) ?? []), tr]);
  for (const [id, list] of by) {
    let rot = 0, ty = 0, sy = 1;
    let alpha: number | null = null;
    for (const tr of list) {
      const v = trackValue(tr, t);
      if (tr.prop === 'rot') rot += v;
      else if (tr.prop === 'ty') ty += v;
      else if (tr.prop === 'sy') sy *= v;
      else if (tr.prop === 'opacity') alpha = v;
    }
    const [ox, oy] = list.find((tr) => tr.origin)?.origin ?? [0.5, 0.5];
    const css = `transform-box:fill-box;transform-origin:${(ox ?? 0.5) * 100}% ${(oy ?? 0.5) * 100}%;transform:translate(0px,${ty.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(1,${sy.toFixed(3)})${alpha === null ? '' : `;opacity:${alpha.toFixed(3)}`}`;
    svg = svg.replace(new RegExp(`<g([^>]*\\sid="${id}")([^>]*)>`), (_m, a: string, b: string) =>
      /\sstyle="/.test(a + b) ? `<g${(a + b).replace(/\sstyle="/, ` style="${css};`)}>` : `<g${a}${b} style="${css}">`);
  }
  return svg;
}

/** Hides the group with this id: opacity="0" on its opening tag. */
export function hideGroup(svg: string, id: string): string {
  return svg.replace(new RegExp(`<g([^>]*\\sid="${id}")`), '<g opacity="0"$1');
}

/** Drops the transform on the opening tag of the group with this id. */
export function stillGroup(svg: string, id: string): string {
  return svg.replace(new RegExp(`<g([^>]*\\sid="${id}"[^>]*?)\\stransform="[^"]*"`), '<g$1');
}

/**
 * Loads a picture. From the network it waits for a free slot and is tried three times: a race asks for
 * some 300 baked pictures at once, and on a phone over 4G (author's iPhone 15/12) a few failed and stayed
 * as the pink placeholder for the whole race (the drivers' bubble most visible).
 */
export function loadImage(url: string): Promise<HTMLImageElement> {
  if (url.startsWith('blob:') || url.startsWith('data:')) return loadImageOnce(url);
  return retry((n) => netSlot(() => loadImageOnce(n ? bust(url, n) : url)));
}

function loadImageOnce(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image failed: ${url}`));
    img.src = url;
  });
}

/** Requests to the network at the same time, at most (pictures and drawings). */
const NET_SLOTS = 24;
let netBusy = 0;
const netQueue: (() => void)[] = [];

async function netSlot<T>(job: () => Promise<T>): Promise<T> {
  if (netBusy >= NET_SLOTS) await new Promise<void>((go) => netQueue.push(go));
  netBusy++;
  try {
    return await job();
  } finally {
    netBusy--;
    netQueue.shift()?.();
  }
}

/** Pause before each new try, in ms: three tries in all. */
const RETRY_WAIT = [400, 1500];

async function retry<T>(job: (attempt: number) => Promise<T>): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await job(n);
    } catch (err) {
      if (n >= RETRY_WAIT.length) throw err;
      await new Promise((r) => setTimeout(r, RETRY_WAIT[n]));
    }
  }
}

/** The address of a new try: the browser must not answer with the failure it remembers. */
function bust(url: string, n: number): string {
  return `${url}${url.includes('?') ? '&' : '?'}retry=${n}`;
}

export function placeholder(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(2, w);
  c.height = Math.max(2, h);
  const g = c.getContext('2d')!;
  // Visible but not in the way: a checked block in the lower middle of the frame (anchor at the bottom).
  const x0 = Math.round(c.width * 0.2);
  const y0 = Math.round(c.height * 0.45);
  g.fillStyle = '#E8508A';
  g.fillRect(x0, y0, c.width - 2 * x0, c.height - y0);
  g.fillStyle = '#222222';
  for (let y = y0; y < c.height; y += 4) for (let x = x0 + ((y - y0) / 4) % 2 * 4; x < c.width - x0; x += 8) g.fillRect(x, y, 4, 4);
  return c;
}

/** Writes a label inside its box: as big as fits the height, shrunk to fit the width. */
function drawLabel(g: CanvasRenderingContext2D, label: NonNullable<RasterOptions['label']>, w: number, h: number): void {
  const [bx = 0, by = 0, bw = 1, bh = 1] = label.box;
  const boxW = bw * w;
  let size = bh * h * 0.8;
  g.font = `italic 700 ${size}px "${label.font}"`;
  const tw = g.measureText(label.text).width;
  if (tw > boxW * 0.92) size *= (boxW * 0.92) / tw;
  g.font = `italic 700 ${size}px "${label.font}"`;
  g.fillStyle = label.color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label.text, (bx + bw / 2) * w, (by + bh / 2) * h);
}
