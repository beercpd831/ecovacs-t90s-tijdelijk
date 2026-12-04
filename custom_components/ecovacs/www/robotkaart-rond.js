// Ronde no-go-zone: de robot houdt zich alleen aan rechthoeken (een veelhoek negeert hij,
// rijtest 4-12-2026). Een ronde zone wordt daarom opgebouwd uit drie rechthoeken met hetzelfde
// middelpunt: liggend (2r x 1,15r), vierkant (1,63r x 1,63r) en staand (1,15r x 2r). Samen dekken
// ze de cirkel; met deze verhoudingen steken de hoeken er het minst buiten: 15,5% van de straal
// (met drie rechthoeken kan het niet krapper: de grootste hoekafstand is r * wortel(1 + 1/3)).
export const ROUND_OVER = Math.sqrt(4 / 3) - 1;
const TOL = 3; // mm speling bij het terugherkennen
const A = Math.sqrt(1 / 3), B = Math.sqrt(2 / 3);

const rectPts = (x1, y1, x2, y2) => [[x1, y2], [x2, y2], [x2, y1], [x1, y1]];
// drie rechthoeken (elk vier hoekpunten in hele mm) voor een cirkel { cx, cy, r }
export function circleRects(s) {
  const r = s.r, h = [[r, r * A], [r * B, r * B], [r * A, r]];
  return h.map(([a, b]) => rectPts(Math.round(s.cx - a), Math.round(s.cy - b), Math.round(s.cx + a), Math.round(s.cy + b)));
}

function box(pts) {
  if (!Array.isArray(pts) || pts.length !== 4) return null;
  const xs = [...new Set(pts.map(p => p[0]))], ys = [...new Set(pts.map(p => p[1]))];
  if (xs.length !== 2 || ys.length !== 2) return null;   // schuin: geen onderdeel van een ronde zone
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
}
const near = (b, e) => Math.abs(b.x1 - e.x1) <= TOL && Math.abs(b.x2 - e.x2) <= TOL && Math.abs(b.y1 - e.y1) <= TOL && Math.abs(b.y2 - e.y2) <= TOL;
const same = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

// zoekt in rechthoekige zones [{ id, pts }] de drietallen die samen een ronde zone zijn;
// geeft [{ ids: [liggend, vierkant, staand], s: { shape: 'circle', cx, cy, r }, exact }]
export function findRound(rects) {
  const list = rects.map(q => ({ id: q.id, pts: q.pts, b: box(q.pts) })).filter(q => q.b), used = new Set(), out = [];
  for (const a of list) {
    if (used.has(a)) continue;
    const w = a.b.x2 - a.b.x1, h = a.b.y2 - a.b.y1; if (w <= h) continue;           // de liggende bepaalt straal en midden-x
    const r = Math.round(w / 2), cx = Math.round((a.b.x1 + a.b.x2) / 2);
    for (const c of list) {
      if (c === a || used.has(c) || Math.abs((c.b.y2 - c.b.y1) - 2 * r) > TOL) continue;   // de staande bepaalt midden-y
      const s = { shape: 'circle', cx, cy: Math.round((c.b.y1 + c.b.y2) / 2), r }, want = circleRects(s), wb = want.map(box);
      if (!near(a.b, wb[0]) || !near(c.b, wb[2])) continue;
      const m = list.find(q => q !== a && q !== c && !used.has(q) && near(q.b, wb[1])); if (!m) continue;
      [a, m, c].forEach(q => used.add(q));
      out.push({ ids: [a.id, m.id, c.id], s, exact: same(a.pts, want[0]) && same(m.pts, want[1]) && same(c.pts, want[2]) });
      break;
    }
  }
  return out;
}
