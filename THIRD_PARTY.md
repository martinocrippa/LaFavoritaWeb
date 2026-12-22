# Third-party components

These are bundled into the published game. Their licences travel with them.

| Component | Version | Licence | Source |
| --- | --- | --- | --- |
| PixiJS | 8.23 | MIT | https://github.com/pixijs/pixijs |
| Leckerli One (via @fontsource/leckerli-one, and in `art/fonts/`) | 5.3 | SIL Open Font License 1.1 | https://fonts.google.com/specimen/Leckerli+One |
| Barlow Condensed (via @fontsource/barlow-condensed, and in `art/fonts/`) | 5.3 | SIL Open Font License 1.1 | https://github.com/jpt/barlow |
| Permanent Marker (via @fontsource/permanent-marker, and in `art/fonts/`) | 5.3 | Apache License 2.0 | https://fonts.google.com/specimen/Permanent+Marker |
| Patrick Hand (in `art/fonts/`) | — | SIL Open Font License 1.1 | https://fonts.google.com/specimen/Patrick+Hand |

The full licence texts ship inside each npm package under `node_modules/` after `npm install`, next to the font files in `art/fonts/`, and in `licenses/` of the built site.

Development-only tools (Vite, TypeScript) are not part of the published site.

## Voices

The pilots' spoken lines (`audio/voci/`) were generated with [ElevenLabs](https://elevenlabs.io) (free plan, non-commercial use). The note travels in `licenses/voci-elevenlabs.txt` of the built site.
