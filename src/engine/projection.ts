// Pseudo-3D projection of the road for one view. Migrated from prototype/js/race.js (project/draw),
// split from the drawing so it can be tested and reused by any renderer and by every split-screen view.
// Pure: it returns screen-space geometry; the renderer decides how to paint it.

import { heightAt, wrapZ, type Segment, type Track } from './track.ts';

export interface Camera {
  /** Lateral position in road half-widths (the player's x). */
  x: number;
  /** World z of the camera. */
  z: number;
  /** Camera height above the road. */
  height: number;
  /** Field of view in degrees. */
  fov: number;
  /** Distance from the camera to the player sprite, in world units. */
  playerDistance?: number;
}

export interface ViewSize {
  width: number;
  height: number;
  /** Width that sets the horizontal scale (default `width`): a view widened past 16:9 shows more of the
   *  countryside on its sides instead of a stretched road (author 14/12, INT-123). */
  scaleWidth?: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** Half road width on screen. */
  w: number;
  scale: number;
}

export interface ProjectedSegment {
  segment: Segment;
  near: ScreenPoint;
  far: ScreenPoint;
  /** Screen y above which this segment's sprites are hidden by nearer hills. */
  clipY: number;
  /** Distance index from the camera (0 = nearest). */
  n: number;
}

export interface Projection {
  /** Visible road strips, nearest first. */
  visible: ProjectedSegment[];
  /** Every scanned segment (also hidden ones), nearest first, for sprites. */
  scanned: ProjectedSegment[];
  /** Screen y of the horizon (far end of the visible road). */
  horizonY: number;
}

export function cameraDepth(fov: number): number {
  return 1 / Math.tan(((fov / 2) * Math.PI) / 180);
}

/** Projects the road ahead of the camera, scanning `drawDistance` segments. */
export function projectRoad(track: Track, cam: Camera, view: ViewSize, drawDistance: number): Projection {
  const { segments } = track;
  const L = track.def.segmentLength;
  const roadW = track.def.roadHalfWidth;
  const N = segments.length;
  const depth = cameraDepth(cam.fov);
  const playerDist = cam.playerDistance ?? cam.height * depth;

  const camZ = wrapZ(track, cam.z);
  const baseIndex = Math.floor(camZ / L) % N;
  const base = segments[baseIndex] as Segment;
  const basePct = (camZ - base.z1) / L;
  const camY = heightAt(track, camZ + playerDist) + cam.height;

  const W2 = view.width / 2;
  const S2 = (view.scaleWidth ?? view.width) / 2;
  const H2 = view.height / 2;
  const project = (worldX: number, worldY: number, worldZ: number): ScreenPoint => {
    const cz = worldZ;
    const scale = depth / cz;
    return {
      x: Math.round(W2 + scale * worldX * S2),
      y: Math.round(H2 - scale * (worldY - camY) * H2),
      w: Math.round(scale * roadW * S2),
      scale,
    };
  };

  const visible: ProjectedSegment[] = [];
  const scanned: ProjectedSegment[] = [];
  let maxY = view.height;
  let x = 0;
  let dx = -(base.curve * basePct);
  const camX = cam.x * roadW;

  for (let n = 0; n < drawDistance; n++) {
    const seg = segments[(baseIndex + n) % N] as Segment;
    const looped = seg.index < baseIndex;
    const zOffset = looped ? track.length : 0;
    const zNear = seg.z1 + zOffset - camZ;
    const zFar = seg.z2 + zOffset - camZ;
    const near = project(x - camX, seg.y1, zNear);
    const far = project(x + dx - camX, seg.y2, zFar);
    x += dx;
    dx += seg.curve;
    const ps: ProjectedSegment = { segment: seg, near, far, clipY: maxY, n };
    scanned.push(ps);
    if (zNear <= depth || far.y >= near.y || far.y >= maxY) continue;
    visible.push(ps);
    maxY = near.y;
  }
  const last = visible[visible.length - 1];
  return { visible, scanned, horizonY: last ? last.far.y : H2 };
}

/** Screen position and size of a sprite standing on a projected segment. */
export function placeSprite(
  ps: ProjectedSegment,
  offset: number,
  worldHeight: number,
  roadHalfWidth: number,
  view: ViewSize,
  /** Position inside the segment, 0 at its near edge to 1 at its far edge: moving things glide
   * through the segment instead of snapping to its start and jumping to the next (they trembled). */
  along = 0,
): { x: number; y: number; height: number } {
  const a = Math.max(0, Math.min(1, along));
  const s = ps.near.scale + (ps.far.scale - ps.near.scale) * a;
  const cx = ps.near.x + (ps.far.x - ps.near.x) * a;
  return {
    x: cx + s * offset * roadHalfWidth * ((view.scaleWidth ?? view.width) / 2),
    y: ps.near.y + (ps.far.y - ps.near.y) * a,
    height: worldHeight * s * (view.height / 2),
  };
}
