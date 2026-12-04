// Kamers en de tekening-overlay: rekenwerk zonder scherm.
// Omtrekken: [{ key, points: [[x, y, soort], ...] }] in mm, zoals get_map_outlines ze geeft.

export function pointIn(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const area = p => Math.abs(p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;

// index van de omtrek waar het punt in ligt (de kleinste als er meer zijn), of -1
export function outlineFor(outl, x, y) {
  let best = -1, ba = Infinity;
  (outl || []).forEach((r, i) => { if (pointIn(r.points, x, y)) { const a = area(r.points); if (a < ba) { ba = a; best = i; } } });
  return best;
}

// Splitslijn door (x, y): axis 'y' = horizontaal (y vast), 'x' = verticaal (x vast).
// Loopt van rand tot rand van de kamer, alleen over het stuk waar het punt in ligt.
export function splitLine(points, x, y, axis) {
  x = Math.round(x); y = Math.round(y);
  if (!pointIn(points, x + 0.01, y + 0.01)) return null;
  const c = axis === 'y' ? 1 : 0, o = 1 - c, at = axis === 'y' ? y : x, pos = axis === 'y' ? x : y, hits = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    if ((p[c] > at + 0.01) === (q[c] > at + 0.01)) continue;   // rand kruist de lijn niet
    hits.push(p[o] + (q[o] - p[o]) * (at + 0.01 - p[c]) / (q[c] - p[c]));
  }
  hits.sort((a, b) => a - b);
  for (let i = 0; i + 1 < hits.length; i += 2) if (pos >= hits[i] && pos <= hits[i + 1]) {
    const a = Math.round(hits[i]), b = Math.round(hits[i + 1]);
    return axis === 'y' ? [[a, y], [b, y]] : [[x, a], [x, b]];
  }
  return null;
}

// Welke omtrek hoort bij welke kamer: het labelpunt van de kamer ligt erin. Bij een U-vorm kan het
// label in de uitsparing liggen (woonkamer om het tapijt); dan krijgt de kamer waarvan het label het
// dichtst bij het midden van de omtrek ligt die omtrek, en de andere de enige omtrek die overblijft.
// rooms: [{ id, x, y }]; geeft per kamer de index in outl, of -1.
export function matchRooms(outl, rooms) {
  const res = rooms.map(() => -1); if (!outl) return res;
  const claim = rooms.map(r => outlineFor(outl, r.x, r.y)), mid = r => { const xs = r.points.map(p => p[0]), ys = r.points.map(p => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  outl.forEach((o, i) => {
    const who = rooms.map((r, k) => k).filter(k => claim[k] === i); if (!who.length) return;
    const [mx, my] = mid(o); who.sort((a, b) => Math.hypot(rooms[a].x - mx, rooms[a].y - my) - Math.hypot(rooms[b].x - mx, rooms[b].y - my));
    res[who[0]] = i;
  });
  const freeO = outl.map((o, i) => i).filter(i => !res.includes(i)), freeR = rooms.map((r, k) => k).filter(k => res[k] < 0);
  if (freeO.length === 1 && freeR.length === 1) res[freeR[0]] = freeO[0];
  return res;
}

// Na splitsen of samenvoegen zet de robot alle omtrekken terug naar zijn eigen meting.
// Kamers die niet meededen (niet in 'touched') krijgen hun omtrek van daarvoor terug.
// before/after: { outl, rooms: [{ id, x, y }] } met het labelpunt van elke kamer.
export function graft(before, after, touched) {
  const out = after.outl.map(r => ({ key: r.key, points: r.points.map(p => [p[0], p[1], p[2]]) }));
  if (!before.outl) return out;
  const skip = new Set(touched.map(String)), mb = matchRooms(before.outl, before.rooms), ma = matchRooms(after.outl, after.rooms);
  before.rooms.forEach((b, k) => {
    if (skip.has(String(b.id)) || mb[k] < 0) return;
    const j = after.rooms.findIndex(r => String(r.id) === String(b.id)); if (j < 0 || ma[j] < 0) return;
    out[ma[j]].points = before.outl[mb[k]].points.map(p => [p[0], p[1], p[2]]);
  });
  return out;
}

// Gelijkvormigheid (draaien, schalen, schuiven) die p1 -> q1 en p2 -> q2 brengt: x' = a x - b y + tx, y' = b x + a y + ty
export function similarity(p1, p2, q1, q2) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1], n = dx * dx + dy * dy; if (!n) return null;
  const ex = q2[0] - q1[0], ey = q2[1] - q1[1], a = (ex * dx + ey * dy) / n, b = (ey * dx - ex * dy) / n;
  return { a, b, tx: q1[0] - (a * p1[0] - b * p1[1]), ty: q1[1] - (b * p1[0] + a * p1[1]) };
}
export const applySim = (m, x, y) => [m.a * x - m.b * y + m.tx, m.b * x + m.a * y + m.ty];
export function invertSim(m) { const n = m.a * m.a + m.b * m.b, a = m.a / n, b = -m.b / n; return { a, b, tx: -(a * m.tx - b * m.ty), ty: -(b * m.tx + a * m.ty) }; }
