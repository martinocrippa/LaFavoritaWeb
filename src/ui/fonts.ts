// The canonical families (master spec §11.3; four since D322, Patrick Hand for the bubbles), bundled locally: no request to Google at runtime.
// Only the weights in use; the latin subset covers Italian accents (U+00C0–U+00FF).
import '@fontsource/leckerli-one/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import '@fontsource/permanent-marker/latin-400.css';
import './patrick-hand.css';

export const FONT_TITLE = 'Leckerli One';
export const FONT_UI = 'Barlow Condensed';
export const FONT_COMIC = 'Permanent Marker';
/** Hand lettering with lower case for the speech bubbles (D322); Permanent Marker stays for engine sounds. */
export const FONT_BUBBLE = 'Patrick Hand';

/** Waits until the fonts are usable, so Pixi texts are not measured with a fallback font. */
export async function loadFonts(): Promise<void> {
  const sample = 'àèéìòù ÈÜÓÒ L’È 3·2·1 FORSA!';
  await Promise.all([
    document.fonts.load(`400 32px "${FONT_TITLE}"`, sample),
    document.fonts.load(`500 32px "${FONT_UI}"`, sample),
    document.fonts.load(`700 32px "${FONT_UI}"`, sample),
    document.fonts.load(`italic 700 32px "${FONT_UI}"`, sample),
    document.fonts.load(`400 32px "${FONT_COMIC}"`, sample),
    document.fonts.load(`400 32px "${FONT_BUBBLE}"`, sample),
  ]);
}
