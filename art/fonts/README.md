# Font di La Favorita (INT-003)

Font ammessi, inclusi localmente: i tre della master spec §11.3 più Patrick Hand per i fumetti, aggiunto con il consenso dell'autore (11/12, INT-067) perché Permanent Marker non ha le minuscole:

| Famiglia | Uso | File | Licenza |
|---|---|---|---|
| Leckerli One 400 | logo e titoli caratterizzanti | `leckerli-one-latin-400-normal.woff2` | SIL OFL 1.1 (`LICENSE-LeckerliOne-OFL.txt`) |
| Barlow Condensed 500/700, normale e corsivo | menu, HUD, numeri, testi funzionali | `barlow-condensed-latin-*.woff2` | SIL OFL 1.1 (`LICENSE-BarlowCondensed-OFL.txt`) |
| Permanent Marker 400 | suoni del motore e scritte a pennarello tutte maiuscole | `permanent-marker-latin-400-normal.woff2` | Apache 2.0 (`LICENSE-PermanentMarker-Apache2.txt`) |
| Patrick Hand 400 | fumetti e battute in maiuscole e minuscole | `patrick-hand-latin-400-normal.woff2` | SIL OFL 1.1 (`LICENSE-PatrickHand-OFL.txt`), da `@fontsource/patrick-hand` 5.3.1 |

Provenienza: pacchetti npm `@fontsource/*` 5.3.1 (sottoinsieme latin, copre italiano e dialetti: à è é ì ò ù ü ö ä ’ … e maiuscole accentate, verificato su tutte le battute di `data/characters.json`). `fonts.css` dichiara le @font-face con percorsi relativi.
Da verificare con Code (INT-003/INT-008): posizione definitiva nel build e audit licenze di release.
