// A drawing split into its animated groups (garage, menus): Design's SVGs keep each moving part in a
// named group (art/anim/lf_anim.json). The drawing is rasterised in layers, in the document order so
// that what is in front stays in front: runs of still parts become one layer each, every animated
// group becomes a container of its own (with its animated sub-groups inside, so they move with it).
// Layers are cropped to what they contain. The shadow never moves ('@root' moves everything else).
// The layers come baked from the build when they are there (COD-014: on the Pi rasterising them took
// seconds per driver), else they are rasterised here; both give the same RigSpec.

import { Container, ImageSource, Rectangle, Sprite, Texture, type TextureSource } from 'pixi.js';
import type { TextureStore } from './textures.ts';
import { loadImage, placeholder } from './textures.ts';
import { trackValue, type AnimTrack } from './anim-tracks.ts';
import { isGroup, type BakedRig, type Box, type ItemSpec, type LayerSpec, type RigSpec } from './baked.ts';

const NOT_DRAWN = new Set(['defs', 'pattern', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'filter', 'symbol', 'style', 'title', 'desc', 'metadata']);

interface Node {
  id: string | null;
  box: Box;
  c: Container;
  tracks: AnimTrack[];
  offset: number;
  baseOpacity: number;
}

/**
 * The key of a rig: drawing, size, resolution, the groups that move (they decide the layers) and the
 * edit made to the drawing. An edit without a name cannot be keyed: such a rig is never baked.
 */
export function rigKey(id: string, width: number, tracks: AnimTrack[], res: number, editKey = ''): string {
  const targets = [...new Set(tracks.map((t) => t.target))].sort().join(',');
  return `${id}@${width.toFixed(2)}x${res}${editKey ? '~' + editKey : ''}:${targets}`;
}

export class Rig {
  readonly root = new Container();
  private readonly nodes: Node[] = [];
  private t = 0;
  /** Drawing size in SVG units. */
  readonly width: number;
  readonly height: number;
  /** Layer textures and their sources, freed with the rig. */
  private textures: Texture[] = [];
  private sources: TextureSource[] = [];

  private constructor(w: number, h: number) {
    this.width = w;
    this.height = h;
  }

  /**
   * Builds the rig of asset `id` drawn `width` logical pixels wide (top-left at 0,0).
   * Missing art becomes the usual placeholder, without movement.
   */
  static async build(
    store: TextureStore, id: string, width: number, tracks: AnimTrack[], res = 2,
    /** Changes the drawing before it is split (the garage's rolling wheels). */
    edit?: (svg: string) => string,
    /** Name of the edit, part of the rig's key (needed for the rig to come baked). */
    editKey?: string,
  ): Promise<Rig> {
    const key = edit && !editKey ? null : rigKey(id, width, tracks, res, editKey);
    const baked = key ? store.bakedRig(key) : null;
    if (baked) {
      try {
        return await Rig.fromBaked(store, baked, width, tracks);
      } catch {
        // A baked file that does not load: the drawing is rasterised as before.
      }
    }
    const live = await liveLayers(store, id, width, tracks, res, edit);
    if (!live) {
      const r = new Rig(width, width);
      const tex = Texture.from(placeholder(width * res, width * res));
      const s = new Sprite(tex);
      s.scale.set(1 / res);
      r.root.addChild(s);
      r.textures.push(tex);
      r.sources.push(tex.source);
      return r;
    }
    if (key) store.recorder?.rig(key, live.spec, live.canvases);
    const textures = live.canvases.map((c) => Texture.from(c));
    return Rig.fromSpec(live.spec, textures, textures.map((t) => t.source), width, tracks);
  }

  private static async fromBaked(store: TextureStore, baked: BakedRig, width: number, tracks: AnimTrack[]): Promise<Rig> {
    const images = await Promise.all(baked.pages.map((p) => loadImage(store.bakedUrl(p))));
    const sources = images.map((img) => new ImageSource({ resource: img }));
    const textures = baked.frames.map(([p, x, y, w, h]) => new Texture({ source: sources[p]!, frame: new Rectangle(x, y, w, h) }));
    return Rig.fromSpec(baked.spec, textures, sources, width, tracks);
  }

  /** Puts the rig together: one sprite per layer, one container per animated group. */
  private static fromSpec(spec: RigSpec, textures: Texture[], sources: TextureSource[], width: number, tracks: AnimTrack[]): Rig {
    const rig = new Rig(spec.w, spec.h);
    rig.textures = textures;
    rig.sources = sources;
    const byId = new Map<string, AnimTrack[]>();
    for (const tr of tracks) byId.set(tr.target, [...(byId.get(tr.target) ?? []), tr]);
    const sprite = (l: LayerSpec) => {
      const s = new Sprite(textures[l.l]);
      s.scale.set(spec.unit);
      s.position.set(l.x, l.y);
      return s;
    };
    // Nodes in the order the groups close (inner groups first), as the live build always made them.
    const fill = (items: ItemSpec[], into: Container) => {
      for (const it of items) {
        if (!isGroup(it)) {
          into.addChild(sprite(it));
          continue;
        }
        const c = new Container();
        into.addChild(c);
        fill(it.items, c);
        rig.nodes.push({ id: it.id, box: it.box, c, tracks: byId.get(it.id) ?? [], offset: Math.random() * 10, baseOpacity: it.op });
      }
    };
    if (spec.shadow) rig.root.addChild(sprite(spec.shadow));
    // '@root': everything but the shadow moves together.
    const body = new Container();
    rig.root.addChild(body);
    fill(spec.body, body);
    const rootTracks = byId.get('@root');
    if (rootTracks) rig.nodes.push({ id: null, box: spec.box, c: body, tracks: rootTracks, offset: 0, baseOpacity: 1 });

    for (const n of rig.nodes) {
      const o = n.tracks.find((t) => t.origin)?.origin ?? [0.5, 0.5];
      if (n.box) {
        const px = n.box.x0 + (n.box.x1 - n.box.x0) * (o[0] ?? 0.5);
        const py = n.box.y0 + (n.box.y1 - n.box.y0) * (o[1] ?? 0.5);
        n.c.pivot.set(px, py);
        n.c.position.set(px, py);
      }
      n.c.alpha = n.baseOpacity;
    }
    rig.root.scale.set(width / spec.w);
    return rig;
  }

  /** `held`: tracks kept at rest this frame (the hen's steps while it stands still). */
  update(dt: number, held?: (tr: AnimTrack) => boolean): void {
    this.t += dt;
    for (const n of this.nodes) {
      let tx = 0, ty = 0, rot = 0, sy = 1, sc = 1;
      let alpha = n.baseOpacity;
      for (const tr of n.tracks) {
        if (held?.(tr)) continue;
        const v = trackValue(tr, this.t, n.offset, n.baseOpacity);
        if (tr.prop === 'tx' || tr.prop === 'x') tx += v;
        else if (tr.prop === 'scale') sc *= v;
        else if (tr.prop === 'ty') ty += v;
        else if (tr.prop === 'rot') rot += v;
        else if (tr.prop === 'sy') sy *= v;
        else if (tr.prop === 'opacity') alpha = v;
      }
      n.c.position.set(n.c.pivot.x + tx, n.c.pivot.y + ty);
      n.c.rotation = (rot * Math.PI) / 180;
      n.c.scale.set(sc, sy * sc);
      n.c.alpha = alpha;
    }
  }

  /** Seconds since the rig started: the clock of the key tracks (`saw`, keyed `sine`), which take no offset. */
  get time(): number {
    return this.t;
  }

  /** Clock of the group `id` (its own offset included): to match an event to one of its pulses. */
  clockOf(id: string): number {
    return this.t + (this.nodes.find((n) => n.id === id)?.offset ?? 0);
  }

  /** How far the group `id` has moved this frame (tx, ty in drawing units): to carry its anchors along. */
  shiftOf(id: string): [number, number] {
    const n = this.nodes.find((m) => m.id === id);
    return n ? [n.c.position.x - n.c.pivot.x, n.c.position.y - n.c.pivot.y] : [0, 0];
  }

  /** Drawing height when `width` wide. */
  heightAt(width: number): number {
    return (width * this.height) / this.width;
  }

  /** Frees the rig with its layers (their GPU textures too: a baked page is shared by its layers). */
  destroy(): void {
    this.root.destroy({ children: true });
    for (const t of this.textures) t.destroy();
    for (const s of this.sources) s.destroy();
    this.textures = [];
    this.sources = [];
  }
}

/**
 * Rasterises the layers of `id` in the browser: the drawing with everything hidden but one run of parts,
 * drawn at full frame and cropped to what it shows. Null if the drawing is missing.
 */
async function liveLayers(
  store: TextureStore, id: string, width: number, tracks: AnimTrack[], res: number, edit?: (svg: string) => string,
): Promise<{ spec: RigSpec; canvases: HTMLCanvasElement[] } | null> {
  const raw = await store.svgText(id);
  const text = raw && edit ? edit(raw) : raw;
  const entry = store.entry(id);
  if (!text || !entry) return null;
  const doc = new DOMParser().parseFromString(text.replace(/<metadata>[\s\S]*?<\/metadata>/, ''), 'image/svg+xml');
  const svg = doc.documentElement;
  const k = (width / entry.width) * res;
  const W = Math.max(1, Math.round(entry.width * k));
  const H = Math.max(1, Math.round(entry.height * k));
  const ids = new Set(tracks.map((t) => t.target));
  const animated = (el: Element) => ids.has(el.id);
  const contains = (el: Element): boolean => animated(el) || [...el.children].some(contains);
  const canvases: HTMLCanvasElement[] = [];

  // Elements kept visible in a layer: the run itself, what is inside it, and its ancestors.
  const raster = async (keep: Element[]): Promise<{ layer: LayerSpec; box: Box } | null> => {
    const keepSet = new Set<Element>();
    for (const e of keep) {
      for (let a: Element | null = e; a; a = a.parentElement) keepSet.add(a);
      e.querySelectorAll('*').forEach((d) => keepSet.add(d));
    }
    const hidden: [Element, string | null][] = [];
    doc.querySelectorAll('*').forEach((e) => {
      if (keepSet.has(e) || NOT_DRAWN.has(e.tagName.toLowerCase())) return;
      // Inside a non-drawn element (pattern content) nothing is hidden.
      if (e.closest('defs,pattern,linearGradient,radialGradient,clipPath,mask,filter,symbol')) return;
      hidden.push([e, e.getAttribute('display')]);
      e.setAttribute('display', 'none');
    });
    // Groups hidden in the drawing but animated in opacity (the blink) are drawn, the alpha moves them.
    const shown: [Element, string | null][] = [];
    for (const e of keepSet) {
      if (animated(e) && e.getAttribute('opacity') === '0') {
        shown.push([e, e.getAttribute('opacity')]);
        e.setAttribute('opacity', '1');
      }
    }
    const out = new XMLSerializer().serializeToString(doc);
    for (const [e, v] of hidden) v === null ? e.removeAttribute('display') : e.setAttribute('display', v);
    for (const [e, v] of shown) v === null ? e.removeAttribute('opacity') : e.setAttribute('opacity', v);

    const url = URL.createObjectURL(new Blob([out], { type: 'image/svg+xml' }));
    let img: HTMLImageElement;
    try {
      img = await loadImage(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const full = document.createElement('canvas');
    full.width = W;
    full.height = H;
    const g = full.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, W, H);
    const data = g.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (data[(y * W + x) * 4 + 3]! > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    const crop = document.createElement('canvas');
    crop.width = x1 - x0 + 1;
    crop.height = y1 - y0 + 1;
    crop.getContext('2d')!.drawImage(full, -x0, -y0);
    canvases.push(crop);
    // Positions in SVG units; the root scales the whole drawing.
    return {
      layer: { l: canvases.length - 1, x: (x0 * entry.width) / W, y: (y0 * entry.height) / H },
      box: { x0: (x0 * entry.width) / W, y0: (y0 * entry.height) / H, x1: ((x1 + 1) * entry.width) / W, y1: ((y1 + 1) * entry.height) / H },
    };
  };

  const union = (a: Box, b: Box): Box =>
    !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };

  // Children of `el` in order: runs of still parts and animated sub-groups. A still group that holds
  // animated parts is opened up in place (its own transform stays in every layer of its children).
  const fill = async (el: Element, into: ItemSpec[]): Promise<Box> => {
    let box: Box = null;
    let run: Element[] = [];
    const flush = async () => {
      if (!run.length) return;
      const l = await raster(run);
      run = [];
      if (l) {
        into.push(l.layer);
        box = union(box, l.box);
      }
    };
    const visit = async (parent: Element) => {
      for (const ch of [...parent.children]) {
        if (NOT_DRAWN.has(ch.tagName.toLowerCase())) continue;
        if (animated(ch)) {
          await flush();
          box = union(box, await group(ch, into));
        } else if (contains(ch)) {
          await flush();
          await visit(ch);
        } else run.push(ch);
      }
    };
    await visit(el);
    await flush();
    return box;
  };

  const group = async (el: Element, into: ItemSpec[]): Promise<Box> => {
    const items: ItemSpec[] = [];
    const op = el.getAttribute('opacity');
    const spec = { id: el.id, box: null as Box, op: op === null ? 1 : Number(op), items };
    into.push(spec);
    if (el.children.length) spec.box = await fill(el, items);
    else {
      const l = await raster([el]);
      if (l) items.push(l.layer);
      spec.box = l?.box ?? null;
    }
    return spec.box;
  };

  const top = [...svg.children].filter((e) => !NOT_DRAWN.has(e.tagName.toLowerCase()));
  const main = top.length === 1 && top[0]!.tagName.toLowerCase() === 'g' && !animated(top[0]!) ? top[0]! : svg;
  const shadowEl = [...main.children].find((e) => e.id === 'shadow');
  let shadow: LayerSpec | null = null;
  if (shadowEl) {
    shadow = (await raster([shadowEl]))?.layer ?? null;
    shadowEl.remove();
  }
  const body: ItemSpec[] = [];
  const box = await fill(main, body);
  return { spec: { w: entry.width, h: entry.height, unit: entry.width / W, shadow, body, box }, canvases };
}
