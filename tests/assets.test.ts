import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { portraitId, stripMetadata, validateManifest, validateSvg, type AssetEntry, type Manifest } from '../src/assets/manifest.ts';

const entry = (over: Partial<AssetEntry> = {}): AssetEntry => ({
  id: 'lf_veh_baldo_rear',
  path: 'art/vehicles/baldo/lf_veh_baldo_rear.svg',
  family: 'veh',
  subject: 'baldo',
  view: 'rear',
  width: 512,
  height: 512,
  anchor: { x: 0.5, y: 1 },
  layers: ['body', 'wheel', 'exhaust'],
  contractVersion: 1,
  ...over,
});

test('manifest: a valid entry passes', () => {
  assert.deepEqual(validateManifest({ contractVersion: 1, assets: [entry(), entry({ id: 'lf_prop_bale', path: 'art/props/lf_prop_bale.svg', family: 'prop', subject: 'bale', view: 'default', layers: [] })] }), []);
});

test('manifest: catches duplicates, bad anchors, wrong paths and missing body', () => {
  const m: Manifest = {
    contractVersion: 1,
    assets: [
      entry(),
      entry(),
      entry({ id: 'lf_veh_baldo_rear_turn1', path: 'prototype/svg/lf_veh_baldo_rear_turn1.svg', anchor: { x: 1.5, y: 1 }, layers: ['wheel'] }),
      entry({ id: 'Baldo-rear', path: 'art/Baldo-rear.svg' }),
    ],
  };
  const msgs = validateManifest(m).filter((i) => i.level === 'error').map((i) => i.message);
  for (const want of ['duplicate id', 'anchor', 'inside art/', 'without a body layer', 'does not follow']) {
    assert.ok(msgs.some((x) => x.includes(want)), `missing error: ${want}`);
  }
});

test('svg: catches remote fonts, text, external links and size mismatch', () => {
  const bad = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="20" height="20"><style>@import url(https://fonts.googleapis.com/x)</style><text>LAP</text><image href="https://example.com/a.png"/></svg>';
  const msgs = validateSvg('x', bad, entry({ width: 10, height: 10 })).map((i) => i.message);
  for (const want of ['remote font', 'text element', 'external reference', 'differs from manifest']) {
    assert.ok(msgs.some((x) => x.includes(want)), `missing: ${want}`);
  }
});

test('svg: provenance metadata is ignored by checks and removed only from build copies', () => {
  const src = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:c2pa="http://c2pa.org/manifest" viewBox="0 0 8 8" width="8" height="8"><rect width="8" height="8"/><metadata><c2pa:manifest>AAAA https://c2pa.org</c2pa:manifest></metadata></svg>';
  assert.deepEqual(validateSvg('x', src).filter((i) => i.level === 'error'), []);
  const out = stripMetadata(src);
  assert.ok(!out.includes('c2pa') && !out.includes('metadata'));
  assert.ok(out.includes('<rect'));
});

test('expressions: historical aliases resolve without duplicate files', () => {
  const m: Manifest = {
    contractVersion: 1,
    assets: [
      entry({ id: 'lf_chr_baldo_portrait_grit', family: 'chr', view: 'portrait', layers: [] }),
      entry({ id: 'lf_chr_baldo_portrait_hit', family: 'chr', view: 'portrait', layers: [] }),
    ],
  };
  assert.equal(portraitId(m, 'baldo', 'signature'), 'lf_chr_baldo_portrait_grit');
  assert.equal(portraitId(m, 'baldo', 'hit'), 'lf_chr_baldo_portrait_hit');
  assert.equal(portraitId(m, 'baldo', 'afraid'), null);
});

test('the Design manifest in art/ is valid (no errors)', { skip: !existsSync(new URL('../art/manifest.json', import.meta.url)) }, () => {
  const m = JSON.parse(readFileSync(new URL('../art/manifest.json', import.meta.url), 'utf8')) as Manifest;
  const errors = validateManifest(m).filter((i) => i.level === 'error');
  assert.deepEqual(errors, []);
});

test('anim hooks: moved groups and event anchors must exist in the drawings', async () => {
  const { validateAnim, clipAssets, svgIds } = await import('../src/assets/manifest.ts');
  const ids = ['lf_veh_baldo_rear', 'lf_veh_baldo_rear_turn1', 'lf_chr_baldo_rear', 'lf_chr_hen_idle'];
  assert.deepEqual(clipAssets('lf_veh_*_rear* + lf_chr_*_rear', ids), ids.slice(0, 3));
  assert.deepEqual([...svgIds('<svg><g id="ears"/><g data-layer="x" id="drive-hat"/></svg>')], ['ears', 'drive-hat']);
  const groups = (id: string) => new Set(id === 'lf_chr_baldo_rear' ? ['ears'] : ['beak']);
  const ok = { a: { appliesTo: 'lf_chr_*_rear', tracks: [{ target: 'ears' }, { target: '@driver' }] },
    h: { appliesTo: 'lf_chr_hen_idle', tracks: [], events: [{ at: 'beak-tip' }, {}], anchors: { lf_chr_hen_idle: { 'beak-tip': [0.8, 0.4] } } } };
  assert.deepEqual(validateAnim(ok, ids, groups), []);
  const bad = { a: { appliesTo: 'lf_chr_*_rear', tracks: [{ target: 'tail' }] }, b: { appliesTo: 'lf_nope_*', tracks: [] },
    h: { appliesTo: 'lf_chr_hen_idle', tracks: [], events: [{ at: 'wing' }], anchors: { lf_chr_gone: { wing: [0, 0] } } } };
  const msgs = validateAnim(bad, ids, groups).map((i) => i.message).join('\n');
  for (const want of ['"tail"', 'matches no drawing', 'unknown drawing lf_chr_gone']) assert.ok(msgs.includes(want), want);
});
