// The road as one mesh filled again each frame (Pi budget, cleanup of 12/12): grass, rumble, road, lane and
// chequered line of every visible strip are coloured quads in a buffer allocated once, instead of a
// Graphics rebuilt and tessellated from about 800 polygons per view per frame.
// The colours come from a small palette texture, one pixel per colour: each quad samples its pixel, so the
// default mesh shader is enough (no vertex colours needed).
import { MeshSimple, Texture } from 'pixi.js';

/**
 * Palettes by colour list, made once and kept (a few pixels each, one per track): destroying them with
 * the race made Pixi warn that a texture was destroyed while still bound to its batch shader.
 */
const PALETTES = new Map<string, { texture: Texture; index: Map<string, number>; width: number }>();

function paletteOf(colors: string[]): { texture: Texture; index: Map<string, number>; width: number } {
  const unique = [...new Set(colors.map((c) => c.toLowerCase()))];
  const key = unique.join(',');
  let p = PALETTES.get(key);
  if (!p) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, unique.length);
    canvas.height = 1;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const index = new Map<string, number>();
    unique.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(i, 0, 1, 1);
      index.set(c, i);
    });
    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'nearest';
    p = { texture, index, width: canvas.width };
    PALETTES.set(key, p);
  }
  return p;
}

export class RoadMesh {
  readonly mesh: MeshSimple;
  private readonly colors: Map<string, number>;
  private readonly paletteWidth: number;
  private vertices: Float32Array;
  private uvs: Float32Array;
  private capacity: number;
  private quads = 0;

  constructor(colors: string[], capacity = 2048) {
    const palette = paletteOf(colors);
    this.colors = palette.index;
    this.paletteWidth = palette.width;
    this.capacity = capacity;
    this.vertices = new Float32Array(capacity * 8);
    this.uvs = new Float32Array(capacity * 8);
    this.mesh = new MeshSimple({ texture: palette.texture, vertices: this.vertices, uvs: this.uvs, indices: RoadMesh.indices(capacity) });
  }

  private static indices(capacity: number): Uint32Array {
    const idx = new Uint32Array(capacity * 6);
    for (let q = 0; q < capacity; q++) {
      const v = q * 4;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
    }
    return idx;
  }

  begin(): void {
    this.quads = 0;
  }

  /** A quad with corners in order (any winding), filled with a colour of the palette. */
  quad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, color: string): void {
    if (this.quads >= this.capacity) this.grow();
    const i = this.quads * 8;
    const v = this.vertices;
    v[i] = x0; v[i + 1] = y0; v[i + 2] = x1; v[i + 3] = y1;
    v[i + 4] = x2; v[i + 5] = y2; v[i + 6] = x3; v[i + 7] = y3;
    const k = this.colors.get(color.toLowerCase()) ?? 0;
    // The centre of the colour's pixel, for every corner.
    const u = (k + 0.5) / this.paletteWidth;
    const uv = this.uvs;
    for (let c = 0; c < 8; c += 2) {
      uv[i + c] = u;
      uv[i + c + 1] = 0.5;
    }
    this.quads++;
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h, color);
  }

  /** Collapses the unused quads and uploads the buffers. */
  end(): void {
    this.vertices.fill(0, this.quads * 8);
    this.mesh.geometry.getBuffer('aPosition').update();
    this.mesh.geometry.getBuffer('aUV').update();
  }

  private grow(): void {
    const cap = this.capacity * 2;
    const v = new Float32Array(cap * 8);
    v.set(this.vertices);
    const uv = new Float32Array(cap * 8);
    uv.set(this.uvs);
    this.vertices = v;
    this.uvs = uv;
    this.capacity = cap;
    this.mesh.geometry.getBuffer('aPosition').data = v;
    this.mesh.geometry.getBuffer('aUV').data = uv;
    this.mesh.geometry.indexBuffer.data = RoadMesh.indices(cap);
  }

  destroy(): void {
    // The palette stays for the next race on the same track (see PALETTES).
    this.mesh.destroy();
  }
}
