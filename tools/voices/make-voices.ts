// The drivers' spoken lines with ElevenLabs (D354). Reads the lines of data/characters.json and the cast
// of data/voices.json, writes one mp3 per line in public/audio/voci/<pilot>/<situation>-<n>.mp3 and the
// list in data/voice-lines.json (what the game reads). Only lines missing or changed are made again, so
// the credits go to new words only. The key: environment variable ELEVENLABS_API_KEY, or the file
// tools/voices/.chiave (never in the repository).
//
//   node tools/voices/make-voices.ts stato                       credits used and left
//   node tools/voices/make-voices.ts cerca [parola]              Italian voices of the library -> tools/voices/catalogo.html
//   node tools/voices/make-voices.ts aggiungi <owner> <id> <pilota>   adds a library voice to the account and gives it to a pilot
//   node tools/voices/make-voices.ts voci                        the voices of the account
//   node tools/voices/make-voices.ts prova [pilota...]           one line per pilot, to listen
//   node tools/voices/make-voices.ts fai [pilota...] [--di-nuovo] [--comunque]   every line missing or changed
//   node tools/voices/make-voices.ts cancella <pilota>          deletes the pilot's voice from the account (frees a slot); files and prompt stay

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const API = 'https://api.elevenlabs.io/v1';
const CONFIG = join(ROOT, 'data', 'voices.json');
const LIST = join(ROOT, 'data', 'voice-lines.json');
const SITUATIONS = ['garage', 'overtake', 'hitGiven', 'hit', 'flip', 'pickup', 'win', 'lose'];

interface Cast { voiceId: string; brief?: string; prompt?: string; settings?: Record<string, unknown>; model?: string }
interface Config { model: string; format: string; settings: Record<string, unknown>; cast: Record<string, Cast>; say: Record<string, string> }
interface Line { file: string; text: string }
type Lines = Record<string, Record<string, Line[]>>;

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

function key(): string {
  const env = process.env.ELEVENLABS_API_KEY?.trim();
  if (env) return env;
  const f = join(ROOT, 'tools', 'voices', '.chiave');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  throw new Error('Manca la chiave: variabile ELEVENLABS_API_KEY oppure file tools/voices/.chiave');
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { 'xi-api-key': key(), 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status} su ${path}: ${(await res.text()).slice(0, 400)}`);
  return res;
}

async function credits(): Promise<{ used: number; limit: number; tier: string }> {
  const s = (await (await call('/user/subscription')).json()) as { character_count: number; character_limit: number; tier: string };
  return { used: s.character_count, limit: s.character_limit, tier: s.tier };
}

/** What the voice reads: the line with the pronunciation fixes of `say`. */
export function spoken(text: string, say: Record<string, string>): string {
  let t = text;
  for (const [written, read] of Object.entries(say)) if (!written.startsWith('$')) t = t.split(written).join(read);
  return t;
}

/** The lines to make: [pilot, situation, index, text], missing or changed ones only unless `all`. */
export function toMake(characters: { subject: string; lines: Record<string, string[]> }[], cast: Record<string, Cast>, done: Lines, only: string[], all: boolean, firstOnly: boolean): [string, string, number, string][] {
  const out: [string, string, number, string][] = [];
  for (const ch of characters) {
    if (only.length && !only.includes(ch.subject)) continue;
    if (!cast[ch.subject]?.voiceId) continue;
    for (const s of firstOnly ? ['garage'] : SITUATIONS) {
      const list = ch.lines[s] ?? [];
      for (const [i, text] of (firstOnly ? list.slice(0, 1) : list).entries()) {
        if (!all && done[ch.subject]?.[s]?.[i]?.text === text && existsSync(join(ROOT, 'public', done[ch.subject]![s]![i]!.file))) continue;
        out.push([ch.subject, s, i, text]);
      }
    }
  }
  return out;
}

async function make(args: string[], firstOnly: boolean): Promise<void> {
  const cfg = readJson<Config>(CONFIG);
  const chars = readJson<{ characters: { subject: string; lines: Record<string, string[]> }[] }>(join(ROOT, 'data', 'characters.json')).characters;
  const list = readJson<{ $note?: string; lines: Lines }>(LIST);
  const only = args.filter((a) => !a.startsWith('--'));
  const missing = only.filter((s) => !cfg.cast[s]?.voiceId);
  if (missing.length) console.log(`Senza voce in data/voices.json, saltati: ${missing.join(', ')}`);
  const jobs = toMake(chars, cfg.cast, list.lines, only, args.includes('--di-nuovo'), firstOnly);
  if (!jobs.length) return console.log('Niente da fare: ogni battuta ha già la sua voce (o nessun pilota ha una voce scelta).');
  const cost = jobs.reduce((n, j) => n + spoken(j[3], cfg.say).length, 0);
  const c = await credits();
  console.log(`${jobs.length} battute, circa ${cost} crediti; restano ${c.limit - c.used} su ${c.limit} (piano ${c.tier}).`);
  if (cost > c.limit - c.used && !args.includes('--comunque')) throw new Error('Crediti insufficienti: scegli meno piloti, o aggiungi --comunque.');
  for (const [subject, situation, i, text] of jobs) {
    const cast = cfg.cast[subject]!;
    const res = await call(`/text-to-speech/${cast.voiceId}?output_format=${cfg.format}`, {
      method: 'POST',
      headers: { Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: spoken(text, cfg.say), model_id: cast.model ?? cfg.model, voice_settings: cast.settings ?? cfg.settings }),
    });
    const file = `audio/voci/${subject}/${situation}-${i + 1}.mp3`;
    mkdirSync(join(ROOT, 'public', 'audio', 'voci', subject), { recursive: true });
    writeFileSync(join(ROOT, 'public', file), Buffer.from(await res.arrayBuffer()));
    const bySituation = (list.lines[subject] ??= {});
    const slot = (bySituation[situation] ??= []);
    slot[i] = { file, text };
    // Saved after every line: an interrupted run keeps what it paid for.
    writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
    console.log(`  ${file}  «${text}»`);
  }
  const after = await credits();
  console.log(`Fatto. Crediti usati ora ${after.used - c.used}, restano ${after.limit - after.used}.`);
}

interface Shared { public_owner_id: string; voice_id: string; name: string; gender?: string; age?: string; accent?: string; descriptive?: string; use_case?: string; description?: string; preview_url?: string; free_users_allowed?: boolean }

async function search(words: string): Promise<void> {
  const q = new URLSearchParams({ language: 'it', page_size: '100', ...(words ? { search: words } : {}) });
  const { voices } = (await (await call(`/shared-voices?${q}`)).json()) as { voices: Shared[] };
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (m) => `&#${m.charCodeAt(0)};`);
  const rows = voices.map((v) => `<tr><td><b>${esc(v.name)}</b><br><small>${esc(v.description).slice(0, 160)}</small></td><td>${esc(v.gender)} · ${esc(v.age)} · ${esc(v.accent)}<br>${esc(v.descriptive)} · ${esc(v.use_case)}</td><td>${v.free_users_allowed ? 'sì' : 'no'}</td><td>${v.preview_url ? `<audio controls preload="none" src="${esc(v.preview_url)}"></audio>` : ''}</td><td><code>aggiungi ${esc(v.public_owner_id)} ${esc(v.voice_id)} PILOTA</code></td></tr>`);
  const html = `<!DOCTYPE html><meta charset="utf-8"><title>Voci italiane</title><style>body{font:14px sans-serif}td{border-bottom:1px solid #ccc;padding:6px;vertical-align:top}code{font-size:12px}</style><h1>Voci italiane della libreria ElevenLabs${words ? `: ${esc(words)}` : ''}</h1><p>Colonna «gratis»: usabile col piano gratuito. Il comando dell'ultima colonna, con il nome del pilota, assegna la voce: <code>node tools/voices/make-voices.ts aggiungi …</code></p><table><tr><th>Voce</th><th>Carattere</th><th>gratis</th><th>Ascolta</th><th>Comando</th></tr>${rows.join('')}</table>`;
  const out = join(ROOT, 'tools', 'voices', 'catalogo.html');
  writeFileSync(out, html);
  console.log(`${voices.length} voci italiane in ${out}`);
}

async function add(owner: string, id: string, subject: string): Promise<void> {
  const cfg = readJson<Config>(CONFIG);
  if (!cfg.cast[subject]) throw new Error(`Pilota sconosciuto: ${subject} (${Object.keys(cfg.cast).join(', ')})`);
  const res = (await (await call(`/voices/add/${owner}/${id}`, { method: 'POST', body: JSON.stringify({ new_name: `La Favorita ${subject}` }) })).json()) as { voice_id: string };
  const text = readFileSync(CONFIG, 'utf8').replace(new RegExp(`("${subject}":\\s*\\{\\s*"voiceId":\\s*)"[^"]*"`), `$1"${res.voice_id}"`);
  writeFileSync(CONFIG, text);
  console.log(`${subject}: voce ${res.voice_id} scritta in data/voices.json`);
}

/** Deletes a pilot's voice from the account (the free plan keeps 3): the mp3 and the prompt stay. */
async function remove(subject: string): Promise<void> {
  const cfg = readJson<Config>(CONFIG);
  const id = cfg.cast[subject]?.voiceId;
  if (!id) throw new Error(`${subject}: nessuna voce da cancellare`);
  await call(`/voices/${id}`, { method: 'DELETE' });
  const text = readFileSync(CONFIG, 'utf8').replace(new RegExp(`("${subject}":\\s*\\{\\s*"voiceId":\\s*)"[^"]*"`), '$1""');
  writeFileSync(CONFIG, text);
  console.log(`${subject}: voce ${id} cancellata dall'account; file e descrizione restano.`);
}

async function mine(): Promise<void> {
  const { voices } = (await (await call('/voices')).json()) as { voices: { voice_id: string; name: string; category: string; labels?: Record<string, string> }[] };
  for (const v of voices) console.log(`${v.voice_id}  ${v.name}  (${v.category}${v.labels ? `, ${Object.values(v.labels).join(', ')}` : ''})`);
}

async function main(): Promise<void> {
  const [cmd = '', ...args] = process.argv.slice(2);
  if (cmd === 'stato') {
    const c = await credits();
    console.log(`Piano ${c.tier}: usati ${c.used} crediti su ${c.limit}, restano ${c.limit - c.used}.`);
  } else if (cmd === 'cerca') await search(args.join(' '));
  else if (cmd === 'aggiungi' && args.length === 3) await add(args[0]!, args[1]!, args[2]!);
  else if (cmd === 'voci') await mine();
  else if (cmd === 'cancella' && args[0]) await remove(args[0]);
  else if (cmd === 'prova') await make(args, true);
  else if (cmd === 'fai') await make(args, false);
  else console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 15).join('\n'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
