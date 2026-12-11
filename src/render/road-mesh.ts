// The road as one mesh filled again each frame (Pi budget, cleanup of 12/12): grass, rumble, road, lane and
// chequered line of every visible strip are coloured quads in a buffer allocated once, instead of a
// Graphics rebuilt and tessellated from about 800 polygons per view per frame.
// The colours come from a small palette texture, one pixel per colour: each quad samples its pixel, so the
// default mesh shader is enough (no vertex colours needed).
import { MeshSimple, Texture } from 'pixi.js';

export class RoadMesh {
  readonly mesh: MeshSimple;
  private readonly colors = new Map<string, number>();
  private readonly palette: HTMLCanvasElement;
  private readonly texture: Texture;
  private vertices: Float32Array;
  private uvs: Float32Array;
  private capacity: number;
  private quads = 0;

  constructor(colors: string[], capacity = 2048) {
    const unique = [...new Set(colors.map((c) => c.toLowerCase()))];
    this.palette = document.createElement('canvas');
    this.palette.width = Math.max(1, unique.length);
    this.palette.height = 1;
    const ctx = this.palette.getContext('2d') as CanvasRenderingContext2D;
    unique.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(i, 0, 1, 1);
      this.colors.set(c, i);
    });
    this.texture = Texture.from(this.palette);
    this.texture.source.scaleMode = 'nearest';
    this.capacity = capacity;
    this.vertices = new Float32Array(capacity * 8);
    this.uvs = new Float32Array(capacity * 8);
    this.mesh = new MeshSimple({ texture: this.texture, vertices: this.vertices, uvs: this.uvs, indices: RoadMesh.indices(capacity) });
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
    const u = (k + 0.5) / this.palette.width;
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
    this.mesh.destroy();
    this.texture.destroy(true);
  }
}
