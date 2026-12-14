// Asset Contract v1 (docs/00-master-spec/ASSET_CONTRACT.md): manifest types, expression aliases
// and validation. The manifest itself is produced by Design (art/manifest.json); Code only reads it.

export const CONTRACT_VERSION = 1;

export const FAMILIES = ['chr', 'veh', 'trk', 'prop', 'fx', 'ui', 'wpn', 'audio'] as const;
export type Family = (typeof FAMILIES)[number];

/** Standard expression set (contract "Espressioni e stati"). */
export const EXPRESSIONS = ['idle', 'effort', 'angry', 'hit', 'afraid', 'happy', 'signature'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Historical names mapped onto the standard set (INT-014). Per character, not global. */
export const EXPRESSION_ALIASES: Record<string, Partial<Record<string, Expression>>> = {
  baldo: { grit: 'signature', win: 'happy' },
  alfonso: { cocky: 'signature', mean: 'angry' },
};

/** Layer vocabulary (INT-010), set with data-layer on SVG groups. */
export const LAYER_VOCABULARY = [
  'body', 'driver', 'wheel', 'track', 'exhaust', 'signature', 'shadow', 'head', 'ear-back', 'ear-front',
  // INT-026: standing and rear characters animated by art/anim/lf_anim.json; effects and player colour.
  'arm', 'legs', 'tail', 'blink', 'ears', 'fx', 'player-color',
];
const LAYER_PATTERNS = [/^eyes-[a-z0-9-]+$/, /^mouth-[a-z0-9-]+$/, /^ear-[a-z0-9-]+$/];

export interface AssetEntry {
  id: string;
  path: string;
  family: string;
  subject: string;
  view: string;
  width: number;
  height: number;
  anchor: { x: number; y: number };
  layers: string[];
  contractVersion: number;
}

export interface Manifest {
  contractVersion: number;
  generatedBy?: string;
  assets: AssetEntry[];
}

export interface Issue {
  level: 'error' | 'warning';
  id: string;
  message: string;
}

// The view/state part is optional: approved baseline props are named lf_prop_<subject> (manifest view "default").
const NAME_RE = /^lf_([a-z]+)_([a-z0-9]+)((?:_[a-z0-9]+)*)$/;

export function isKnownLayer(layer: string): boolean {
  return LAYER_VOCABULARY.includes(layer) || LAYER_PATTERNS.some((re) => re.test(layer));
}

/** Checks the manifest entries alone (no file access). */
export function validateManifest(m: Manifest): Issue[] {
  const issues: Issue[] = [];
  const error = (id: string, message: string) => issues.push({ level: 'error', id, message });
  const warn = (id: string, message: string) => issues.push({ level: 'warning', id, message });

  if (m.contractVersion !== CONTRACT_VERSION) error('manifest', `contractVersion ${m.contractVersion}, expected ${CONTRACT_VERSION}`);
  const seen = new Set<string>();
  for (const a of m.assets) {
    if (seen.has(a.id)) error(a.id, 'duplicate id');
    seen.add(a.id);
    const match = NAME_RE.exec(a.id);
    if (!match) error(a.id, 'id does not follow lf_<family>_<subject>[_<view>][_<variant>]');
    else {
      if (match[1] !== a.family) error(a.id, `family in name (${match[1]}) differs from field (${a.family})`);
      if (match[2] !== a.subject) error(a.id, `subject in name (${match[2]}) differs from field (${a.subject})`);
    }
    if (!(FAMILIES as readonly string[]).includes(a.family)) error(a.id, `unknown family ${a.family}`);
    if (a.contractVersion !== CONTRACT_VERSION) error(a.id, `contractVersion ${a.contractVersion}`);
    const file = a.path.split('/').pop() ?? '';
    if (file !== `${a.id}.svg` && file !== `${a.id}.png` && file !== `${a.id}.ogg`) error(a.id, `file name ${file} does not match id`);
    if (!a.path.startsWith('art/')) error(a.id, 'path must be inside art/ (canonical source)');
    if (a.path.includes('_superseded')) error(a.id, 'superseded asset listed in the manifest');
    if (!(a.width > 0 && a.height > 0)) error(a.id, `invalid size ${a.width}×${a.height}`);
    const { x, y } = a.anchor ?? { x: NaN, y: NaN };
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) error(a.id, `anchor (${x}, ${y}) outside 0–1`);
    for (const l of a.layers ?? []) if (!isKnownLayer(l)) warn(a.id, `layer "${l}" not in the INT-010 vocabulary`);
    if (a.family === 'veh' && a.view.startsWith('rear') && !a.layers.includes('body')) error(a.id, 'vehicle rear view without a body layer');
  }
  return issues;
}

/** Checks one SVG source against the contract (text only, no rendering). */
export function validateSvg(id: string, svg: string, entry?: AssetEntry): Issue[] {
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ level: 'error', id, message });
  const warn = (message: string) => issues.push({ level: 'warning', id, message });
  const head = /<svg\b[^>]*>/.exec(svg)?.[0];
  if (!head) return [{ level: 'error', id, message: 'no <svg> root' }];
  if (!svg.trimEnd().endsWith('</svg>')) error('not closed with </svg>');
  const vb = /\sviewBox="([^"]+)"/.exec(head)?.[1];
  if (!vb) error('missing viewBox');
  const w = Number(/\swidth="([\d.]+)"/.exec(head)?.[1]);
  const h = Number(/\sheight="([\d.]+)"/.exec(head)?.[1]);
  if (!(w > 0 && h > 0)) error('missing width/height on <svg>');
  if (entry && (w !== entry.width || h !== entry.height)) error(`size ${w}×${h} differs from manifest ${entry.width}×${entry.height}`);
  if (vb) {
    const parts = vb.trim().split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) error(`bad viewBox "${vb}"`);
    else if (w > 0 && h > 0 && Math.abs(parts[2]! / parts[3]! - w / h) > 0.01) warn('viewBox aspect differs from width/height');
  }
  // No external references or remote fonts (offline requirement).
  const body = svg.replace(/<c2pa:manifest[\s\S]*?<\/c2pa:manifest>/g, '').replace(/<metadata[\s\S]*?<\/metadata>/g, '');
  if (/(?:href|src)\s*=\s*"(?:https?:)?\/\//.test(body)) error('external reference');
  if (/@import|fonts\.googleapis|@font-face/.test(body)) error('remote font or stylesheet import');
  if (/<text\b/.test(body)) error('text element (dynamic text must come from the game fonts)');
  if (/<filter\b/.test(body)) warn('SVG filter (must not be essential)');
  if (/<image\b/.test(body)) warn('embedded raster image');
  if (body.length > 64 * 1024) warn(`large source (${Math.round(body.length / 1024)} KB without metadata)`);
  return issues;
}

/** Resolves a character expression to an asset id, following the historical aliases. */
export function portraitId(m: Manifest, subject: string, expression: Expression): string | null {
  const direct = `lf_chr_${subject}_portrait_${expression}`;
  if (m.assets.some((a) => a.id === direct)) return direct;
  const aliases = EXPRESSION_ALIASES[subject] ?? {};
  for (const [old, std] of Object.entries(aliases)) {
    const id = `lf_chr_${subject}_portrait_${old}`;
    if (std === expression && m.assets.some((a) => a.id === id)) return id;
  }
  return null;
}

/** Removes provenance metadata from a build copy. The source in art/ is never modified. */
export function stripMetadata(svg: string): string {
  return svg
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
    .replace(/<c2pa:manifest[\s\S]*?<\/c2pa:manifest>/g, '')
    .replace(/\s+xmlns:c2pa="[^"]*"/g, '');
}

/** The parts of an animation clip (art/anim/lf_anim.json) that hook into the drawings. */
export interface AnimHooks {
  appliesTo: string;
  tracks: { target: string }[];
  events?: { at?: string }[];
  anchors?: Record<string, Record<string, number[]>>;
}

/** Asset ids matched by a clip's `appliesTo` ("lf_veh_*_rear* + lf_chr_*_rear"). */
export function clipAssets(appliesTo: string, ids: string[]): string[] {
  const res = appliesTo.split('+').map((p) => new RegExp('^' + p.trim().replace(/\*/g, '[a-z0-9_]*') + '$'));
  return ids.filter((id) => res.some((re) => re.test(id)));
}

/**
 * Hooks between the animation file and the drawings (Asset Contract «Animazione», INT-001): every group
 * a track moves exists in at least one drawing of the clip ('@…' are whole parts moved by the code), every drawing with anchors exists, and
 * every anchor an event appears at is given for at least one drawing. `groupsOf` gives the group ids of a drawing.
 */
export function validateAnim(clips: Record<string, AnimHooks>, ids: string[], groupsOf: (id: string) => Set<string>): Issue[] {
  const issues: Issue[] = [];
  for (const [name, clip] of Object.entries(clips)) {
    const drawings = clipAssets(clip.appliesTo, ids);
    if (!drawings.length) {
      issues.push({ level: 'error', id: name, message: `appliesTo "${clip.appliesTo}" matches no drawing` });
      continue;
    }
    const groups = new Set(drawings.flatMap((d) => [...groupsOf(d)]));
    for (const t of new Set(clip.tracks.map((tr) => tr.target))) {
      if (!t.startsWith('@') && !groups.has(t)) issues.push({ level: 'error', id: name, message: `track target "${t}" is in none of its drawings` });
    }
    const anchors = clip.anchors ?? {};
    for (const d of Object.keys(anchors)) {
      if (!ids.includes(d)) issues.push({ level: 'error', id: name, message: `anchors for unknown drawing ${d}` });
    }
    const named = new Set(Object.values(anchors).flatMap((a) => Object.keys(a)));
    for (const at of new Set((clip.events ?? []).flatMap((e) => (e.at ? [e.at] : [])))) {
      if (!named.has(at)) issues.push({ level: 'error', id: name, message: `event anchor "${at}" is given for no drawing` });
    }
  }
  return issues;
}

/** Ids of the elements of an SVG (the groups the animation can move). */
export function svgIds(svg: string): Set<string> {
  return new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] as string));
}
