// End-of-race board over the race (spec §5.2: finishers by time, the others by distance after the
// grace period; gap from the winner; combat points, spec §5, at most 3). Layout, fonts and colours
// from Design's art/ui/lf_ui_results_board.json (INT-028, 12 rows); words from data/texts.json.
// The same board shows the championship table between races (screens/podium.ts).

import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import boardJson from '../../art/ui/lf_ui_results_board.json' with { type: 'json' };
import { FONT_UI } from './fonts.ts';
import { content } from '../core/content.ts';
import { combatPoints, lapLabel, standings, type RaceState, type Racer } from '../core/race.ts';
import { formatTime, PLAYER_COLORS, type HudArt } from './race-hud.ts';
import { LOGICAL_HEIGHT, LOGICAL_WIDTH, stageExtra } from '../render/layout.ts';

type Column = 'pos' | 'name' | 'time' | 'combat';
const B = boardJson;

/** Text and colour of each cell of a row. */
export function resultRow(race: RaceState, r: Racer, i: number, winner: Racer | undefined): Record<Column, [string, string]> {
  const c = B.colors;
  const humanIndex = race.racers.filter((o) => o.human).indexOf(r);
  const who = humanIndex >= 0 ? (PLAYER_COLORS[humanIndex] ?? c.chalk) : c.chalk;
  const time: [string, string] = !r.finished
    ? [lapLabel(race, r, content.texts.lap), c.dnf]
    : r === winner
      ? [formatTime(r.finishTime), c.winnerTime]
      : [`+${formatTime(r.finishTime - (winner?.finishTime ?? 0))}`, c.gap];
  const points = combatPoints(r);
  return {
    pos: [String(i + 1), who],
    name: [r.character.name.toUpperCase(), who],
    time,
    combat: [points > 0 ? `+${points}` : '', c.combat],
  };
}

export function showResults(parent: Container, race: RaceState, art: HudArt, frame?: { x: number; y: number; w: number }): Container {
  const order = standings(race);
  const winner = order[0]?.finished ? order[0] : undefined;
  const rows = order.slice(0, B.rows.count).map((r, i) => resultRow(race, r, i, winner));
  return showBoard(parent, art.tex.get('lf_ui_results_board'), content.texts.results, rows, frame);
}

export type BoardRow = Record<Column, [string, string]>;

/** The chalk board with its four columns: race results, and the championship table between races. */
export function showBoard(parent: Container, texture: Texture | undefined, headers: Record<Column, string>, rows: BoardRow[], frame?: { x: number; y: number; w: number }): Container {
  const root = new Container();
  root.addChild(new Graphics().rect(-stageExtra(), 0, LOGICAL_WIDTH + 2 * stageExtra(), LOGICAL_HEIGHT).fill({ color: '#222222', alpha: 0.55 }));
  const [bw, bh] = B.viewBox as [number, number];
  // The board fits the logical screen (960×540) with a small margin, or the frame given (top-left and
  // width, under a title); k converts board units.
  const k = frame ? frame.w / bw : Math.min(1, (LOGICAL_HEIGHT - 20) / bh);
  const bx = frame ? frame.x : (LOGICAL_WIDTH - bw * k) / 2;
  const by = frame ? frame.y : (LOGICAL_HEIGHT - bh * k) / 2;
  const board = new Sprite(texture);
  board.width = bw * k;
  board.height = bh * k;
  board.position.set(bx, by);
  root.addChild(board);

  const cell = (text: string, col: Column, rowTop: number, rowH: number, size: number, fill: string) => {
    if (!text) return;
    const { x0, x1, align } = B.columns[col];
    const t = new Text({ text, resolution: 2, style: { fontFamily: FONT_UI, fontWeight: '700', fontStyle: B.font.italic ? 'italic' : 'normal', fontSize: Math.round(size * k), fill } });
    const ax = align === 'left' ? 0 : align === 'right' ? 1 : 0.5;
    t.anchor.set(ax, 0.5);
    // Shrink long names to the column width.
    const room = (x1 - x0) * k;
    if (t.width > room) t.scale.set(room / t.width);
    t.position.set(bx + (x0 + (x1 - x0) * ax) * k, by + (rowTop + rowH / 2) * k);
    root.addChild(t);
  };

  for (const col of ['pos', 'name', 'time', 'combat'] as const) cell(headers[col], col, B.header.top, B.header.height, B.font.headerSize, B.colors.header);

  rows.slice(0, B.rows.count).forEach((row, i) => {
    const top = B.rows.top + i * B.rows.height;
    for (const col of ['pos', 'name', 'time', 'combat'] as const) cell(row[col][0], col, top, B.rows.height, B.font.size, row[col][1]);
  });
  parent.addChild(root);
  return root;
}
