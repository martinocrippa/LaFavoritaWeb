// The drivers' spoken lines (D354): one recording per line of data/characters.json, made once by
// tools/voices/make-voices.ts (ElevenLabs) and listed in data/voice-lines.json. Pure module: it only finds
// the file of a line. A line is spoken only if its recording was made from the same words: a line changed
// in the Character Book stays silent (the bubble and the driver's noise remain) until it is made again.

import linesJson from '../../data/voice-lines.json' with { type: 'json' };

export interface VoiceLine {
  /** Path from the site root, e.g. audio/voci/baldo/garage-1.mp3. */
  file: string;
  /** The words the recording was made from. */
  text: string;
}

type Lines = Record<string, Record<string, VoiceLine[]>>;
const LINES = (linesJson as { lines?: Lines }).lines ?? {};

/** The recording of a driver's line, or null when there is none for these words. */
export function voiceFile(subject: string, situation: string, text: string, lines: Lines = LINES): string | null {
  return lines[subject]?.[situation]?.find((l) => l.text === text)?.file ?? null;
}

/** Every recording of a driver (to load them before a race). */
export function voiceFiles(subject: string, lines: Lines = LINES): string[] {
  return Object.values(lines[subject] ?? {}).flatMap((list) => list.map((l) => l.file));
}
