// Muren van de robotkaart: rekenwerk zonder scherm, zodat het los te testen is.
// Een kamer is { key, points: [[x, y, soort], ...] } in mm; de soort hoort bij de rand
// die in dat punt eindigt: '1' buitenmuur, '2' muur tussen twee kamers, '3-1-0' open grens.
export const WALL_MIN = 10;    // kleinste afstand tot de naastliggende evenwijdige muur, mm
export const WALL_GRID = 50;   // raster bij slepen, mm
export const WALL_NEAR = 80;   // binnen deze afstand springt een muur op de lijn van een andere

const clone = rooms => rooms.map(r => ({ key: r.key, points: r.points.map(p => [p[0], p[1], p[2]]) }));

// Rechte muren: horizontale en verticale randen, over alle kamers heen samengevoegd als ze
// op dezelfde lijn liggen en elkaar raken. axis 'x' = verticale muur op x = at.
export function wallsOf(rooms) {
  const lines = new Map();
  for (const r of rooms) r.points.forEach((b, j) => {
    const a = r.points[(j + r.points.length - 1) % r.points.length];
    const axis = a[0] === b[0] && a[1] !== b[1] ? 'x' : a[1] === b[1] && a[0] !== b[0] ? 'y' : null;
    if (!axis) return;
    const o = axis === 'x' ? 1 : 0, k = axis + ':' + a[1 - o];
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k).push({ from: Math.min(a[o], b[o]), to: Math.max(a[o], b[o]), kind: b[2] });
  });
  const out = [];
  for (const [k, segs] of lines) {
    const [axis, at] = k.split(':'); let cur = null;
    for (const s of segs.sort((p, q) => p.from - q.from)) {
      if (cur && s.from <= cur.to) { cur.to = Math.max(cur.to, s.to); cur.kinds.add(s.kind); }
      else out.push(cur = { axis, at: +at, from: s.from, to: s.to, kinds: new Set([s.kind]) });
    }
  }
  for (const w of out) { w.open = [...w.kinds].every(q => String(q).startsWith('3')); w.id = w.axis + w.at + ':' + w.from; }
  return out;
}

// hoekpunten die bij een muur horen: [kamerindex, puntindex]
function onWall(rooms, w) {
  const c = w.axis === 'x' ? 0 : 1, o = 1 - c, out = [];
  rooms.forEach((r, ri) => r.points.forEach((p, pi) => { if (p[c] === w.at && p[o] >= w.from && p[o] <= w.to) out.push([ri, pi]); }));
  return out;
}

// tot waar een muur mag: niet op of voorbij een buurpunt aan dezelfde rand
export function wallRange(rooms, w) {
  const c = w.axis === 'x' ? 0 : 1; let lo = -Infinity, hi = Infinity;
  for (const [ri, pi] of onWall(rooms, w)) { const ps = rooms[ri].points, n = ps.length;
    for (const q of [ps[(pi + n - 1) % n], ps[(pi + 1) % n]]) { if (q[c] < w.at) lo = Math.max(lo, q[c] + WALL_MIN); else if (q[c] > w.at) hi = Math.min(hi, q[c] - WALL_MIN); } }
  return [lo, hi];
}

// verplaatst een muur naar 'to' (mm); geeft nieuwe kamers terug, de invoer blijft heel
export function moveWall(rooms, w, to) {
  const c = w.axis === 'x' ? 0 : 1, [lo, hi] = wallRange(rooms, w), v = Math.round(Math.min(hi, Math.max(lo, to))), out = clone(rooms);
  for (const [ri, pi] of onWall(rooms, w)) out[ri].points[pi][c] = v;
  return out;
}

// waar een gesleepte muur op vastklikt: de lijn van een andere muur, anders het raster vanaf 'base'
export function snapWall(rooms, w, to, base = 0) {
  let best = null;
  for (const q of wallsOf(rooms)) if (q.axis === w.axis && q.at !== w.at && Math.abs(q.at - to) <= WALL_NEAR && (best == null || Math.abs(q.at - to) < Math.abs(best - to))) best = q.at;
  return best != null ? best : Math.round((to - base) / WALL_GRID) * WALL_GRID + base;
}

const okRooms = r => Array.isArray(r) && r.every(q => q && Array.isArray(q.points));
// zelfde kamers, zelfde aantal hoekpunten en soorten: dan past een bewaarde stand nog
export function sameShape(a, b) {
  return okRooms(a) && okRooms(b) && a.length === b.length && a.every((r, i) => r.key === b[i].key && r.points.length === b[i].points.length && r.points.every((p, j) => p[2] === b[i].points[j][2]));
}
export function sameRooms(a, b) {
  return sameShape(a, b) && a.every((r, i) => r.points.every((p, j) => p[0] === b[i].points[j][0] && p[1] === b[i].points[j][1]));
}

// Wat er getekend wordt: elk randstuk apart. 'wall' = muur, 'door' = opening in een muur
// (open stuk met aan beide kanten muur in dezelfde lijn), 'split' = grens tussen twee kamers zonder muur.
export function wallSegs(rooms) {
  const out = [], seen = new Set();
  for (const r of rooms) { const P = r.points, n = P.length;
    const axis = j => { const a = P[(j + n - 1) % n], b = P[j]; return a[0] === b[0] ? 'x' : a[1] === b[1] ? 'y' : 'd'; };
    const open = j => String(P[j][2]).startsWith('3');
    for (let j = 0; j < n; j++) { const a = P[(j + n - 1) % n], b = P[j]; if (a[0] === b[0] && a[1] === b[1]) continue;
      const ax = axis(j), pj = (j + n - 1) % n, nj = (j + 1) % n;
      const type = !open(j) ? 'wall' : ax !== 'd' && axis(pj) === ax && axis(nj) === ax && !open(pj) && !open(nj) ? 'door' : 'split';
      const k = [a[0] + ',' + a[1], b[0] + ',' + b[1]].sort().join('|') + type; if (seen.has(k)) continue; seen.add(k);
      out.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], type }); } }
  return out;
}
