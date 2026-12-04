import assert from 'node:assert/strict';
import { circleRects, findRound, ROUND_OVER } from '../../custom_components/ecovacs/www/robotkaart-rond.js';

const box = p => ({ x1: Math.min(...p.map(q => q[0])), x2: Math.max(...p.map(q => q[0])), y1: Math.min(...p.map(q => q[1])), y2: Math.max(...p.map(q => q[1])) });
const inside = (b, x, y) => x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2;
for (const s of [{ cx: 1040, cy: -1650, r: 387 }, { cx: -3, cy: 7, r: 250 }, { cx: 5000, cy: 5000, r: 1001 }, { cx: 0, cy: 0, r: 51 }]) {
  const R = circleRects(s); assert.equal(R.length, 3); R.forEach(p => { assert.equal(p.length, 4); p.flat().forEach(v => assert.ok(Number.isInteger(v))); });
  const B = R.map(box);
  // de hele cirkel valt binnen de drie rechthoeken...
  for (let i = 0; i < 720; i++) { const a = i * Math.PI / 360, x = s.cx + s.r * Math.cos(a), y = s.cy + s.r * Math.sin(a); assert.ok(B.some(b => inside({ x1: b.x1 - 1, x2: b.x2 + 1, y1: b.y1 - 1, y2: b.y2 + 1 }, x, y)), `gat bij ${i / 2} graden, r ${s.r}`); }
  // ...en ze steken er nergens meer dan 15,5% van de straal buiten
  for (const b of B) for (const [x, y] of [[b.x1, b.y1], [b.x1, b.y2], [b.x2, b.y1], [b.x2, b.y2]]) assert.ok(Math.hypot(x - s.cx, y - s.cy) <= s.r * (1 + ROUND_OVER) + 2);
  // hoekvolgorde zoals een gewone rechthoekige zone
  assert.deepEqual(R[0], [[B[0].x1, B[0].y2], [B[0].x2, B[0].y2], [B[0].x2, B[0].y1], [B[0].x1, B[0].y1]]);
  // en terug te herkennen, ook door elkaar en met andere zones erbij
  const rects = [{ id: '9', pts: [[0, 0], [10, 0], [10, 10], [0, 10]] }, { id: 'c', pts: R[2] }, { id: 'a', pts: R[0] }, { id: 'b', pts: R[1] }];
  const g = findRound(rects); assert.equal(g.length, 1); assert.deepEqual(g[0].ids, ['a', 'b', 'c']); assert.deepEqual(g[0].s, { shape: 'circle', cx: s.cx, cy: s.cy, r: s.r });
  assert.ok(g[0].exact);
}
assert.ok(Math.abs(ROUND_OVER - 0.1547) < 0.0001);
// twee ronde zones naast elkaar
const A = circleRects({ cx: 0, cy: 0, r: 300 }), Bq = circleRects({ cx: 2000, cy: 100, r: 400 });
let g = findRound([...A.map((pts, i) => ({ id: 'a' + i, pts })), ...Bq.map((pts, i) => ({ id: 'b' + i, pts }))]);
assert.deepEqual(g.map(q => q.s.r).sort(), [300, 400]);
// geen ronde zone: losse rechthoeken, maar twee van de drie, of verkeerde verhoudingen
assert.equal(findRound(A.slice(0, 2).map((pts, i) => ({ id: i, pts }))).length, 0);
assert.equal(findRound([[[0, 0], [100, 0], [100, 100], [0, 100]], [[10, 10], [90, 10], [90, 90], [10, 90]], [[20, 20], [80, 20], [80, 80], [20, 80]]].map((pts, i) => ({ id: i, pts }))).length, 0);
assert.equal(findRound([]).length, 0);
// andere hoekvolgorde (zone in de app verschoven): nog steeds herkend, maar niet 'exact'
g = findRound(A.map((pts, i) => ({ id: i, pts: [pts[2], pts[3], pts[0], pts[1]] }))); assert.equal(g.length, 1); assert.ok(!g[0].exact);
// een paar millimeter afwijking mag, een centimeter niet
const nudge = (R, d) => R.map((pts, i) => ({ id: i, pts: i === 1 ? pts.map(p => [p[0] + d, p[1]]) : pts }));
assert.equal(findRound(nudge(A, 2)).length, 1); assert.equal(findRound(nudge(A, 12)).length, 0);
// schuine rechthoek doet niet mee
assert.equal(findRound([{ id: 0, pts: [[0, 0], [10, 5], [5, 15], [-5, 10]] }, ...A.map((pts, i) => ({ id: 'a' + i, pts }))]).length, 1);
console.log('utest rond ok');
