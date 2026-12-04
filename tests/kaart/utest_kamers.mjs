import assert from 'node:assert/strict';
import { pointIn, outlineFor, matchRooms, splitLine, graft, similarity, applySim, invertSim } from '../../custom_components/ecovacs/www/robotkaart-kamers.js';
const parse = t => ({ key: t.split(';')[0], points: t.split(';').slice(1).map(p => { const [x, y, k] = p.split(','); return [+x, +y, k]; }) });
// stand van 4-12 16:45: tapijt, gang (met toilet en meterkast), toilet, keuken, woonkamer (U-vorm)
const NOW = () => ['0;2375,-4575,3-1-0;2375,-75,3-1-0;6375,-75,3-1-0;6375,-4575,3-1-0',
  '1;2825,6915,1;2825,3625,2;2825,2775,3-1-0;2825,1325,2;-425,1325,2;-425,4450,1;-415,4450,1;-415,3955,1;565,3955,1;565,4450,1;565,4535,2;565,5460,3-1-0;565,5920,2;-425,5920,2;-425,6925,1;2825,6925,1',
  '2;-425,4450,1;-425,5920,1;565,5920,2;565,5460,2;565,4535,3-1-0;565,4450,2',
  '3;2825,3625,3-1-0;2825,6915,2;7975,6915,1;7975,-75,1;-425,-75,3-1-0;-425,1325,1;2825,1325,2;2825,2775,2',
  '4;-425,-75,1;2375,-75,3-1-0;2375,-4575,3-1-0;6375,-4575,3-1-0;6375,-75,3-1-0;7975,-75,3-1-0;7975,-1075,1;7965,-1075,1;7965,-5700,1;-425,-5700,1'].map(parse);
const INFO = [{ id: '0', x: 4375, y: -2325 }, { id: '1', x: 1225, y: 4025 }, { id: '5', x: 25, y: 5075 }, { id: '6', x: 4825, y: 2625 }, { id: '7', x: 3925, y: -2875 }];

// in welke omtrek ligt een punt
assert.ok(pointIn(NOW()[0].points, 4375, -2325) && !pointIn(NOW()[0].points, 100, 100));
assert.deepEqual(INFO.map(r => outlineFor(NOW(), r.x, r.y)), [0, 1, 2, 3, 0]);     // het label van de woonkamer ligt op het tapijt...
assert.equal(outlineFor(NOW(), 1000, -3000), 4);                                    // ...maar links van het tapijt is het woonkamer
assert.equal(outlineFor(NOW(), 100, 4200), -1);                                     // meterkast hoort nergens bij
assert.equal(outlineFor(NOW(), 99999, 0), -1);

assert.deepEqual(matchRooms(NOW(), INFO), [0, 1, 2, 3, 4]);                           // tapijt krijgt zijn eigen omtrek, woonkamer de U
assert.deepEqual(matchRooms(NOW(), [...INFO].reverse()), [4, 3, 2, 1, 0]);
assert.deepEqual(matchRooms(null, INFO), [-1, -1, -1, -1, -1]);
assert.deepEqual(matchRooms(NOW(), [{ id: 'x', x: 99999, y: 0 }]), [-1]);
// splitslijn van rand tot rand door het aangetikte punt
assert.deepEqual(splitLine(NOW()[3].points, 5000, 3000, 'y'), [[2825, 3000], [7975, 3000]]);     // keuken, naast de gang
assert.deepEqual(splitLine(NOW()[3].points, 5000, 500, 'y'), [[-425, 500], [7975, 500]]);        // keuken, onder de gang: hele breedte
assert.deepEqual(splitLine(NOW()[3].points, 5000, 3000, 'x'), [[5000, -75], [5000, 6915]]);
assert.deepEqual(splitLine(NOW()[4].points, 1000, -3000, 'y'), [[-425, -3000], [2375, -3000]]);  // U-vorm: alleen het linkerbeen
assert.deepEqual(splitLine(NOW()[4].points, 7000, -3000, 'y'), [[6375, -3000], [7965, -3000]]);
assert.deepEqual(splitLine(NOW()[4].points, 4000, -5000, 'x'), [[4000, -5700], [4000, -4575]]);
assert.equal(splitLine(NOW()[4].points, 4000, -3000, 'y'), null);                               // punt ligt op het tapijt, niet in de woonkamer
assert.deepEqual(splitLine(NOW()[0].points, 3000.4, -2000.6, 'x'), [[3000, -4575], [3000, -75]]); // hele millimeters

// na splitsen of samenvoegen zet de robot alle omtrekken terug: ongemoeide kamers krijgen hun oude omtrek weer
const FACT = () => ['0;2375,-4575,3-1-0;2375,-75,3-1-0;6375,-75,3-1-0;6375,-4575,3-1-0',
  '1;2825,6075,1;2825,3625,2;2825,2775,3-1-0;2825,1325,2;-425,1325,2;-425,4375,1;525,4375,3-1-0;525,5825,3-1-0;-425,5825,3-1-0;-425,6925,1;2825,6925,1',
  '2;-425,4375,3-1-0;-425,5825,1;525,5825,3-1-0;525,4375,3-1-0',
  '3;2825,3625,3-1-0;2825,6075,2;7975,6075,1;7975,3000,3-1-0;2825,3000,3-1-0',
  '4;-425,-75,1;2375,-75,3-1-0;2375,-4575,3-1-0;6375,-4575,3-1-0;6375,-75,3-1-0;7975,-75,3-1-0;7975,-1075,1;7675,-1075,1;7675,-6125,1;-425,-6125,1',
  '5;2825,3000,3-1-0;7975,3000,3-1-0;7975,-75,1;-425,-75,3-1-0;-425,1325,1;2825,1325,2;2825,2775,2'].map(parse);
// keuken (id 6) is gesplitst: bovenste deel blijft 6, onderste deel wordt 8
const AFTER = [{ id: '0', x: 4375, y: -2325 }, { id: '1', x: 1225, y: 4025 }, { id: '5', x: 25, y: 5075 }, { id: '6', x: 5400, y: 4500 }, { id: '7', x: 1000, y: -2875 }, { id: '8', x: 4000, y: 1000 }];
const g = graft({ outl: NOW(), rooms: INFO }, { outl: FACT(), rooms: AFTER }, ['6']);
assert.deepEqual(g[1].points, NOW()[1].points); assert.deepEqual(g[2].points, NOW()[2].points);   // gang en toilet met hun muren terug
assert.deepEqual(g[3].points, FACT()[3].points); assert.deepEqual(g[5].points, FACT()[5].points); // de gesplitste kamer: wat de robot ervan maakte
assert.deepEqual(g[0].points, NOW()[0].points);
assert.deepEqual(g[4].points, NOW()[4].points);    // woonkamer (U-vorm, label ligt op het tapijt): ook terug
assert.deepEqual(g.map(r => r.key), ['0', '1', '2', '3', '4', '5']); assert.equal(FACT()[1].points.length, 11);
assert.deepEqual(graft({ outl: NOW(), rooms: INFO }, { outl: FACT(), rooms: AFTER }, ['0', '1', '5', '6', '7']), FACT());
assert.deepEqual(graft({ outl: null, rooms: INFO }, { outl: FACT(), rooms: AFTER }, []), FACT());

// uitlijnen van de tekening met twee punten
let m = similarity([0, 0], [100, 0], [10, 20], [10, 220]);   // kwartslag en twee keer zo groot
const near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9, `${a} != ${b}`);
near(applySim(m, 0, 0), [10, 20]); near(applySim(m, 100, 0), [10, 220]); near(applySim(m, 0, 50), [-90, 20]);
near(applySim(invertSim(m), ...applySim(m, 37, -12)), [37, -12]);
m = similarity([10, 10], [20, 30], [10, 10], [20, 30]); near([m.a, m.b], [1, 0]); near([m.tx, m.ty], [0, 0]);
assert.equal(similarity([5, 5], [5, 5], [0, 0], [1, 1]), null);
console.log('utest kamers ok');
