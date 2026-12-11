# La Favorita

**A Crazy and Funny Agro Race**: una corsa di kart pseudo-3D, ma con trattori, mietitrebbie e motocarri al posto delle auto. Si corre su dodici piste della campagna italiana, dalle Crete Senesi alla Brianza, con armi da cascina: mitraglia al mais, sparamele, balle di grano, galline, il barilotto di grappa e la Gazzosa al peperoncino per il turbo.

Da 1 a 4 giocatori sullo stesso schermo, con tastiera, gamepad o comandi a tocco. Gira interamente nel browser: nessun backend, nessun account, nessun dato raccolto.

**Gioca online:** <https://martinocrippa.github.io/LaFavoritaWeb/>

## Come si gioca in locale

Serve **Node.js 24 o più recente** e un browser con WebGL (Edge, Chrome o Firefox recenti).

```
npm install
npm run dev
```

Poi apri <http://localhost:5180>. Internet serve solo per l'installazione.

### Comandi

| | Giocatore 1 | Giocatore 2 |
| --- | --- | --- |
| Sterzo | `←` `→` | `A` `D` |
| Gas / freno | `↑` `↓` | `W` `S` |
| Spara davanti | `SPAZIO`, `CTRL` destro o `K` | `Q` o `X` |
| Spara dietro | `SHIFT` destro o `L` | `E` o `Y` |
| Pausa | `ESC` o `INVIO` | `TAB` |

Dal terzo giocatore in poi servono i gamepad. I tasti si cambiano nelle opzioni. Su telefono e tablet compaiono i pulsanti a tocco.

## Licenze

Codice sotto licenza MIT (vedi [LICENSE](LICENSE)). I disegni in `art/` restano di tutti i diritti riservati. Componenti di terzi e font: [THIRD_PARTY.md](THIRD_PARTY.md).
