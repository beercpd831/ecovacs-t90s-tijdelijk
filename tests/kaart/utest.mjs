import assert from 'node:assert/strict';
import { wallsOf, wallSegs, moveWall, snapWall, sameShape, sameRooms, WALL_MIN } from '../../custom_components/ecovacs/www/robotkaart-muren.js';

const parse = t => ({ key: t.split(';')[0], points: t.split(';').slice(1).map(p => { const [x, y, k] = p.split(','); return [+x, +y, k]; }) });
// wat de robot op 2026-12-04 11:28 teruggaf: woonkamer, gang (met toilethap), keuken, toilet
const R = () => [
  '0;7975,475,3-1-0;7975,-1075,1;7675,-1075,1;7675,-6125,1;-425,-6125,1;-425,475,1',
  '1;2825,6075,1;2825,3625,2;2825,2775,3-1-0;2825,1325,2;-425,1325,2;-425,4375,1;525,4375,3-1-0;525,5825,3-1-0;-425,5825,3-1-0;-425,6925,1;2825,6925,1',
  '2;-425,475,3-1-0;-425,1325,1;2825,1325,2;2825,2775,2;2825,3625,3-1-0;2825,6075,2;7975,6075,1;7975,475,1',
  '3;-425,4375,3-1-0;-425,5825,1;525,5825,3-1-0;525,4375,3-1-0',
].map(parse);
const wall = (rooms, axis, at) => wallsOf(rooms).find(w => w.axis === axis && w.at === at);
const pts = (rooms, key) => rooms.find(r => r.key === key).points.map(p => p[0] + ',' + p[1]);

// muren: rechte stukken over kamers heen samengevoegd
const W = wallsOf(R());
assert.deepEqual([wall(R(), 'x', 2825).from, wall(R(), 'x', 2825).to, wall(R(), 'x', 2825).id], [1325, 6925, 'x2825:1325']);
assert.deepEqual([wall(R(), 'x', -425).from, wall(R(), 'x', -425).to], [-6125, 6925]);            // hele linker buitenmuur
assert.deepEqual([wall(R(), 'x', 7975).from, wall(R(), 'x', 7975).to], [-1075, 6075]);
assert.deepEqual([wall(R(), 'x', 7675).from, wall(R(), 'x', 7675).to], [-6125, -1075]);          // de sprong is een eigen muur
assert.ok(wall(R(), 'y', 475).open && !wall(R(), 'x', 2825).open);                               // splitslijn is geen muur
assert.equal(W.filter(w => w.axis === 'y' && w.at === 6925).length, 1);
assert.equal(new Set(W.map(w => w.id)).size, W.length);

// gedeelde muur gang/keuken: beide kamers, met de deurpunten
let m = moveWall(R(), wall(R(), 'x', 2825), 3000);
assert.deepEqual(pts(m, '1'), ['3000,6075', '3000,3625', '3000,2775', '3000,1325', '-425,1325', '-425,4375', '525,4375', '525,5825', '-425,5825', '-425,6925', '3000,6925']);
assert.deepEqual(pts(m, '2'), ['-425,475', '-425,1325', '3000,1325', '3000,2775', '3000,3625', '3000,6075', '7975,6075', '7975,475']);
assert.deepEqual(pts(m, '0'), pts(R(), '0')); assert.deepEqual(pts(m, '3'), pts(R(), '3'));
assert.deepEqual(m[1].points.map(p => p[2]), R()[1].points.map(p => p[2]));                      // soorten ongewijzigd
assert.deepEqual(pts(R(), '1')[0], '2825,6075');                                                  // invoer niet aangetast

// buitenmuur boven: alleen de gang (keuken eindigt op 6075), buren rekken mee
m = moveWall(R(), wall(R(), 'y', 6925), 7000);
assert.deepEqual(pts(m, '1').slice(-2), ['-425,7000', '2825,7000']); assert.deepEqual(pts(m, '2'), pts(R(), '2'));

// begrenzing: niet voorbij of op de buurmuur
m = moveWall(R(), wall(R(), 'x', 525), -9000); assert.equal(m[3].points[2][0], -425 + WALL_MIN); assert.equal(m[1].points[6][0], -425 + WALL_MIN);
m = moveWall(R(), wall(R(), 'x', 7675), 9999); assert.equal(m[0].points[2][0], 7975 - WALL_MIN);
m = moveWall(R(), wall(R(), 'y', 6925), 0); assert.equal(m[1].points[9][1], 6075 + WALL_MIN);     // gang-top blijft boven keuken-top (hoekpunt 2825,6075)

// snap: lijn van een andere muur binnen 80 mm, anders raster van 50 mm vanaf het nulpunt
assert.equal(snapWall(R(), wall(R(), 'x', 7675), 7930), 7975);
assert.equal(snapWall(R(), wall(R(), 'x', 7675), 7812), 7800);
assert.equal(snapWall(R(), wall(R(), 'x', 7675), 7812, -425), 7825);
assert.equal(snapWall(R(), wall(R(), 'x', 2825), 2830, -425), 2825);                                    // eigen lijn telt als raster, niet als andere muur
assert.equal(snapWall(R(), wall(R(), 'y', 6075), 6880), 6925);

// schuine rand: niet te verplaatsen, de rest wel
const S = [parse('0;0,0,1;1000,0,1;1500,500,1;1500,1000,1;0,1000,1')];
assert.deepEqual(wallsOf(S).map(w => w.axis + w.at).sort(), ['x0', 'x1500', 'y0', 'y1000']);
m = moveWall(S, wallsOf(S).find(w => w.axis === 'y' && w.at === 0), -200); assert.deepEqual(pts(m, '0'), ['0,-200', '1000,-200', '1500,500', '1500,1000', '0,1000']);

// vorm vergelijken
assert.ok(sameShape(R(), moveWall(R(), wall(R(), 'x', 2825), 3000)));
assert.ok(!sameShape(R(), R().slice(0, 3)));
const k = R(); k[0].points[0][2] = '1'; assert.ok(!sameShape(R(), k));
const q = R(); q[1].points.pop(); assert.ok(!sameShape(R(), q));
assert.ok(sameRooms(R(), R()) && !sameRooms(R(), moveWall(R(), wall(R(), 'x', 2825), 3000)));
assert.ok(!sameShape(R(), null) && !sameShape(R(), [{ key: '0' }]));
// tekenen: deuren open, splitslijnen apart, gedeelde randen één keer
const G = wallSegs(R()), has = (x1, y1, x2, y2, type) => G.some(g => g.type === type && ((g.x1 === x1 && g.y1 === y1 && g.x2 === x2 && g.y2 === y2) || (g.x1 === x2 && g.y1 === y2 && g.x2 === x1 && g.y2 === y1)));
assert.ok(has(2825, 3625, 2825, 2775, 'door'));                 // deur gang/keuken
assert.ok(has(2825, 6075, 2825, 3625, 'wall') && has(2825, 2775, 2825, 1325, 'wall'));
assert.ok(has(-425, 475, 7975, 475, 'split'));                  // splitslijn woonkamer/keuken
assert.ok(has(525, 4375, 525, 5825, 'split'));                  // toilet zoals de robot het na splitsen tekent: geen muren
assert.equal(G.filter(g => g.type === 'door').length, 1);       // de deur zit in twee kamers maar wordt één keer geteld
assert.equal(G.filter(g => g.x1 === 2825 && g.x2 === 2825 && Math.min(g.y1, g.y2) === 2775).length, 1);
console.log('utest ok');
