// T02 Crete Senesi (prototype layout): white gravel road, ups and downs, clay and ochre fields.
// Pseudo-3D segments in the classic arcade way: each segment has a curve and a height.
(function () {
  const SEG = 200;            // segment length
  const ROAD_W = 2000;        // half road width in world units
  const RUMBLE = 3;           // segments per colour band
  const C = {
    light: { road: '#E4D8BE', grass: '#D7C29A', rumble: '#A4232E', lane: '#F4EEE2' },
    dark:  { road: '#D8CBAE', grass: '#C9B184', rumble: '#EFEBEA', lane: null },
    start: { road: '#F4EEE2', grass: '#D7C29A', rumble: '#222222', lane: null }
  };
  const segments = [];
  const ease = (a, b, p) => a + (b - a) * ((-Math.cos(p * Math.PI) / 2) + 0.5);
  function lastY() { return segments.length ? segments[segments.length - 1].p2.world.y : 0; }
  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n, curve,
      p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
      p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
      color: Math.floor(n / RUMBLE) % 2 ? C.dark : C.light,
      sprites: [], cars: []
    });
  }
  function addRoad(enter, hold, leave, curve, height) {
    const startY = lastY(), endY = startY + height * SEG, total = enter + hold + leave;
    for (let i = 0; i < enter; i++) addSegment(ease(0, curve, i / enter), ease(startY, endY, i / total));
    for (let i = 0; i < hold; i++) addSegment(curve, ease(startY, endY, (enter + i) / total));
    for (let i = 0; i < leave; i++) addSegment(ease(curve, 0, i / leave), ease(startY, endY, (enter + hold + i) / total));
  }
  // layout: straight start, rolling hills (saliscendi), S-bends, a long sweeper, back to start
  addRoad(25, 25, 25, 0, 0);
  addRoad(30, 30, 30, 0, 40);
  addRoad(25, 40, 25, -3, -20);
  addRoad(25, 30, 25, 4, 30);
  addRoad(30, 20, 30, 0, -50);
  addRoad(20, 30, 20, -5, 20);
  addRoad(20, 30, 20, 5, -30);
  addRoad(40, 60, 40, 2, 40);
  addRoad(25, 25, 25, 0, -30);
  addRoad(30, 40, 30, -4, 20);
  addRoad(25, 25, 25, 0, -lastY() / SEG);
  segments[2].color = C.start; segments[3].color = C.start;
  const len = segments.length * SEG;

  // props
  function sprite(i, name, offset, h) { if (segments[i]) segments[i].sprites.push({ name, offset, h }); }
  for (let i = 30; i < segments.length; i += 9) {
    const r = (i * 7919) % 100;
    if (r < 35) sprite(i, 'lf_prop_cypress', (r % 2 ? 1 : -1) * (1.5 + (r % 7) / 5), 2600);
    else if (r < 55) sprite(i, 'lf_prop_bale', (r % 2 ? 1 : -1) * (1.35 + (r % 5) / 10), 800);
  }
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (Math.abs(s.curve) > 2.5 && i % 12 === 0) sprite(i, 'lf_prop_chevron', s.curve > 0 ? -1.3 : 1.3, 1000);
  }
  [120, 400, 700].forEach((i) => sprite(i, 'lf_prop_farmhouse', (i % 2 ? 1 : -1) * 3.4, 3200));
  [60, 330, 520, 810].forEach((i) => sprite(i, 'lf_chr_hen_idle', (i % 2 ? -1 : 1) * 1.2, 600));
  // corn crates on the road: visible, the player chooses to take them
  const pickups = [90, 260, 470, 640, 900].filter((i) => i < segments.length).map((i, k) => ({ seg: i, offset: [-0.5, 0.4, 0, -0.3, 0.5][k], taken: false }));

  // minimap: integrate the curves into a 2D path
  const pts = []; let x = 0, y = 0, a = 0;
  segments.forEach((s, i) => { a += s.curve * 0.0016; x += Math.sin(a); y -= Math.cos(a); if (i % 4 === 0) pts.push([x, y]); });
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const sc = Math.min(170 / (maxX - minX || 1), 120 / (maxY - minY || 1));
  const map = pts.map(([px, py]) => [15 + (px - minX) * sc + (170 - (maxX - minX) * sc) / 2, 15 + (py - minY) * sc + (120 - (maxY - minY) * sc) / 2]);

  window.Track = {
    SEG, ROAD_W, segments, length: len, pickups,
    find: (z) => segments[Math.floor(((z % len) + len) % len / SEG) % segments.length],
    mapPath: map,
    mapPoint(z) { const i = Math.floor((((z % len) + len) % len) / SEG / 4) % map.length; return map[i]; }
  };
})();
