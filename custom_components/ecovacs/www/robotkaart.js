// Robotkaart: no-go-zones van de Ecovacs-robot bekijken en op maat bewerken.
// Stijl: /config/www/tb/STIJL.md (common.js levert kleuren, typografie en Base).
// Nodig: de tijdelijke Ecovacs-integratie met de acties ecovacs.get_map_zones,
// ecovacs.set_map_zone, ecovacs.delete_map_zone, ecovacs.get_map_outlines en ecovacs.set_map_outlines.
import '/local/tb/common.js?v=4';
import { wallsOf, wallSegs, moveWall, snapWall, wallRange, sameShape, sameRooms } from './robotkaart-muren.js?v=11';
import { matchRooms, splitLine, graft, applySim, invertSim } from './robotkaart-kamers.js?v=11';
import { circleRects, findRound, ROUND_OVER } from './robotkaart-rond.js?v=10';

const TB = window.__TB;
const MM = 50;            // millimeters per eenheid in de kaart-SVG van de integratie
const SEG = 16;           // hoekpunten van een ronde zone
const ROBOT_R = 175;      // straal robot in mm, alleen als schaal op de kaart
const GRID = 1000;        // rasterafstand in mm
const SNAP = 10;          // slepen springt per 10 mm
const MIN = 100;          // kleinste zijde of diameter in mm

// Lagen. Alleen 'edit: true' is te bewerken; nieuwe lagen komen hier bij.
const LAYERS = {
  vw: { name: 'No-go-zone', plural: 'No-go-zones', nw: 'Nieuwe zone', edit: true, shapes: [['rect', '+ Rechthoek'], ['line', '+ Lijn'], ['circle', '+ Rond']] },
  mw: { name: 'Niet-dweilen-zone', plural: 'Niet-dweilen-zones', edit: false },
  ct: { name: 'Tapijt', plural: 'Tapijten', nw: 'Nieuw tapijt', edit: true, shapes: [['rect', '+ Rechthoek'], ['circle', '+ Rond']] },
};
// Wat de robot op een tapijt doet (het getal is wat de robot ervoor gebruikt)
const CARPET = [['3', 'Geen toegang'], ['1', 'Alleen vacuüm'], ['2', 'Alleen passeren'], ['0', 'Zoals op de vloer']];
const carpetName = v => (CARPET.find(c => c[0] === String(v)) || [0, 'onbekend'])[1];

// Kamersoort uit de robot (als de kamer geen eigen naam heeft)
const ROOMS = ['Kamer', 'Woonkamer', 'Eetkamer', 'Slaapkamer', 'Studeerkamer', 'Keuken', 'Badkamer', 'Wasruimte', 'Lounge', 'Berging', 'Kinderkamer', 'Serre', 'Gang', 'Balkon', 'Fitnessruimte'];

const nl = (v, d = 1) => v.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });
const parseNl = s => { const v = parseFloat(String(s).trim().replace(/\s/g, '').replace(',', '.')); return Number.isFinite(v) ? v : null; };
const snap = v => Math.round(v / SNAP) * SNAP;
// kamers: [id, naam, soort, buren, .., x, y, ...]; de naam is leeg zolang je hem niet hebt gewijzigd
const parseRooms = zones => zones.filter(z => z.type === 'ar' && Array.isArray(z.raw) && z.raw.length > 6).map(z => ({ id: String(z.id), own: String(z.raw[1] || '').trim(), type: +z.raw[2] || 0, nb: String(z.raw[3] || '').split('-').filter(Boolean), x: +z.raw[5], y: +z.raw[6] }))
  .map(r => ({ ...r, name: r.own || ROOMS[r.type] || 'Kamer' })).filter(r => Number.isFinite(r.x) && Number.isFinite(r.y));
// de tekening-overlay blijft in deze browser: afbeelding in IndexedDB, plaatsing in localStorage
const idb = () => new Promise((res, rej) => { const q = indexedDB.open('robotkaart', 1); q.onupgradeneeded = () => q.result.createObjectStore('overlay'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const idbDo = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('overlay', mode), q = fn(tx.objectStore('overlay')); tx.oncomplete = () => { db.close(); res(q.result); }; tx.onerror = () => { db.close(); rej(tx.error); }; }); };
// inklapbare blokken: wat open staat blijft open, ook na opnieuw laden
const openState = () => { try { return JSON.parse(localStorage.getItem('robotkaart-open')) || {}; } catch (e) { return {}; } };
const fold = (S, key, title, body) => `<details class="card" data-d="${key}" ${S.open[key] ? 'open' : ''}><summary title="${title} tonen of verbergen"><span class="lbl">${title}</span></summary>${body}</details>`;
const cloneRooms = rooms => rooms.map(r => ({ key: r.key, points: r.points.map(q => [q[0], q[1], q[2]]) }));
const CAL = ['Tik op de tekening een hoek aan, bijvoorbeeld linksonder.', 'Tik nu op de kaart waar die hoek hoort.', 'Sleep de tekening groter of kleiner, bijvoorbeeld aan de hoek rechtsboven, tot hij past. Het eerste punt blijft liggen en de verhouding blijft gelijk.'];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- vormen -------------------------------------------------------------
// Een zone is intern { shape:'rect', x1,y1,x2,y2 } | { shape:'circle', cx,cy,r } | { shape:'poly', pts }
// in millimeters van de robotkaart (x naar rechts, y omhoog).
export function shapeFromPoints(pts, type) {
  // een rond tapijt kent de robot zelf: [midden x, midden y], [breedte, hoogte]
  if (type === 'ct' && pts.length === 2) return { shape: 'circle', cx: pts[0][0], cy: pts[0][1], r: Math.round(pts[1][0] / 2) };
  if (pts.length === 2) return { shape: 'line', x1: pts[0][0], y1: pts[0][1], x2: pts[1][0], y2: pts[1][1] };
  if (pts.length === 4) {
    const xs = [...new Set(pts.map(p => p[0]))], ys = [...new Set(pts.map(p => p[1]))];
    if (xs.length === 2 && ys.length === 2) return { shape: 'rect', x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
  }
  if (pts.length >= 8) {
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const d = pts.map(p => Math.hypot(p[0] - cx, p[1] - cy)), avg = d.reduce((a, b) => a + b, 0) / d.length;
    // de robot rekent in hele millimeters, dus een paar mm speling
    if (avg > 0 && d.every(v => Math.abs(v - avg) <= Math.max(4, avg * 0.02)))
      return { shape: 'circle', cx: Math.round(cx), cy: Math.round(cy), r: Math.round(avg * Math.cos(Math.PI / pts.length)) };
  }
  return { shape: 'poly', pts: pts.map(p => [p[0], p[1]]) };
}
export function pointsFromShape(s, type) {
  if (type === 'ct') {
    // tapijt: hoekvolgorde en ronde vorm zoals de app ze stuurt
    if (s.shape === 'circle') return [[Math.round(s.cx), Math.round(s.cy)], [Math.round(s.r * 2), Math.round(s.r * 2)]];
    if (s.shape === 'rect') return [[s.x1, s.y2], [s.x1, s.y1], [s.x2, s.y1], [s.x2, s.y2]].map(p => p.map(Math.round));
  }
  if (s.shape === 'line') return [[s.x1, s.y1], [s.x2, s.y2]].map(p => p.map(Math.round));
  if (s.shape === 'rect') return [[s.x1, s.y2], [s.x2, s.y2], [s.x2, s.y1], [s.x1, s.y1]].map(p => p.map(Math.round));
  if (s.shape === 'circle') {
    // omgeschreven veelhoek: de hele cirkel valt binnen de zone
    const R = s.r / Math.cos(Math.PI / SEG);
    return Array.from({ length: SEG }, (_, i) => { const a = Math.PI / 2 - i * 2 * Math.PI / SEG; return [Math.round(s.cx + R * Math.cos(a)), Math.round(s.cy + R * Math.sin(a))]; });
  }
  return s.pts.map(p => p.map(Math.round));
}
const samePts = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
const bbox = s => {
  if (s.shape === 'rect') return { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 };
  if (s.shape === 'line') return { x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) };
  if (s.shape === 'circle') return { x1: s.cx - s.r, y1: s.cy - s.r, x2: s.cx + s.r, y2: s.cy + s.r };
  const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
};
function moveShape(s, dx, dy) {
  if (s.shape === 'rect' || s.shape === 'line') return { ...s, x1: s.x1 + dx, x2: s.x2 + dx, y1: s.y1 + dy, y2: s.y2 + dy };
  if (s.shape === 'circle') return { ...s, cx: s.cx + dx, cy: s.cy + dy };
  return { ...s, pts: s.pts.map(p => [p[0] + dx, p[1] + dy]) };
}

// hoekpunten uit een SVG-pad (M m L l H h V v Z z), in SVG-eenheden
export function pathPoints(d) {
  const t = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) || [], out = [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, c = '';
  const n = () => parseFloat(t[i++]);
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) { c = t[i++]; if (c === 'z' || c === 'Z') { x = sx; y = sy; c = ''; } continue; }
    if (c === 'M') { x = n(); y = n(); sx = x; sy = y; c = 'L'; }
    else if (c === 'm') { x += n(); y += n(); sx = x; sy = y; c = 'l'; }
    else if (c === 'L') { x = n(); y = n(); }
    else if (c === 'l') { x += n(); y += n(); }
    else if (c === 'H') x = n();
    else if (c === 'h') x += n();
    else if (c === 'V') y = n();
    else if (c === 'v') y += n();
    else { i++; continue; }
    out.push([x, y]);
  }
  return out;
}

const CSS = `
.wrap{--heat:#E5675F;--bad:#E5675F}
/* Uitzondering op 'alleen tokens' (vastgelegd in STIJL.md): het kaartbeeld is in elk thema licht,
   dus lijnen op de kaart hebben een vaste donkere inkt en een vaste keuzekleur nodig. */
.map{--kaart-inkt:#4a5058;--kaart-keuze:#0B57D0}
details.card>summary{min-height:44px;display:flex;align-items:center;cursor:pointer;list-style:none}
details.card>summary::after{content:'▾';margin-left:auto;color:var(--mut)}
details.card[open]>summary::after{content:'▴'}
details.card>summary::-webkit-details-marker{display:none}
details.card[open]>summary{margin-bottom:8px}
details.card>summary .lbl{margin:0}
details.card:not([open]){padding-top:8px;padding-bottom:8px}
details.card[open]{padding-top:8px}
.legend i.l{display:inline-block;width:16px;height:0;border-top:3px solid var(--mut);vertical-align:middle;margin-right:4px}
.legend i.l.d{border-top:2px dotted var(--mut)}
.cols{display:grid;grid-template-columns:minmax(0,2fr) minmax(300px,1fr);gap:16px;align-items:start}
@media (max-width:900px){.cols{grid-template-columns:minmax(0,1fr)}}
@media (max-width:600px){h1{font-size:22px}}
.side{display:flex;flex-direction:column;gap:16px;min-width:0}
.map{width:100%;height:auto;max-height:76vh;touch-action:pan-y;user-select:none;-webkit-user-select:none;border-radius:8px}
.map text{font-size:var(--fs);fill:var(--mut);font-variant-numeric:tabular-nums}
.map text.room{fill:var(--kaart-inkt);fill-opacity:.62;font-size:calc(var(--fs) * 1.2);font-weight:600;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.map .gridl{stroke:#000;stroke-opacity:.13;stroke-width:1;vector-effect:non-scaling-stroke;fill:none}
.map .zone.t-ct .shp{fill:color-mix(in srgb,var(--kaart-inkt) 14%,transparent);stroke:var(--kaart-inkt);stroke-width:1.5;stroke-dasharray:3 3}
.map .zone.t-ct.noacc .shp{stroke:var(--bad)}
.map .zone.t-ct.sel .shp{fill:color-mix(in srgb,var(--kaart-inkt) 26%,transparent);stroke-width:3;stroke-dasharray:none}
.map .zone .shp{fill:color-mix(in srgb,var(--bad) 22%,transparent);stroke:var(--bad);stroke-width:2;vector-effect:non-scaling-stroke;cursor:grab;touch-action:none}
.map .zone.sel .shp{fill:color-mix(in srgb,var(--bad) 34%,transparent);stroke-width:3}
.map .zone line.shp{stroke-width:3;stroke-linecap:round}
.map .zone.sel line.shp{stroke-width:5}
.map .hitl{stroke:transparent;stroke-width:26;vector-effect:non-scaling-stroke;cursor:grab;touch-action:none}
.map .zone.del .shp{fill:none;stroke-dasharray:4 4;opacity:.6}
.map .zone.ro .shp{cursor:default;fill:color-mix(in srgb,var(--grid) 16%,transparent);stroke:var(--grid)}
.map .zone text{fill:var(--fg);text-anchor:middle;dominant-baseline:central;pointer-events:none;font-weight:600}
.map .wall{stroke:var(--kaart-inkt);stroke-width:4;stroke-linecap:round;vector-effect:non-scaling-stroke;fill:none;pointer-events:none}
.map .wall.split{stroke-width:1.5;stroke-dasharray:1 7;stroke-opacity:.55}
.map .wall.selw{stroke:var(--kaart-keuze);stroke-width:6;stroke-opacity:.9}
.map .rsel{fill:color-mix(in srgb,var(--kaart-keuze) 14%,transparent);stroke:none;pointer-events:none}
.map .cut{stroke:var(--kaart-keuze);stroke-width:3;stroke-dasharray:8 5;vector-effect:non-scaling-stroke;pointer-events:none}
.map .calp{fill:var(--kaart-keuze);stroke:#fff;stroke-width:1.5;vector-effect:non-scaling-stroke;pointer-events:none}
.map.aim{cursor:crosshair;touch-action:none}
.map.aim .zone{pointer-events:none}

.map .hitw{stroke:transparent;stroke-width:44;vector-effect:non-scaling-stroke;touch-action:none}
.map.walls .zone{pointer-events:none;opacity:.45}
.map .cov{fill:none;stroke:var(--bad);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke;pointer-events:none}
.map .hit{fill:transparent;touch-action:none;cursor:nwse-resize}
.map .hnd{fill:var(--bg);stroke:var(--fg);stroke-width:2;vector-effect:non-scaling-stroke;pointer-events:none}
.map .org{stroke:var(--fg);stroke-width:2;vector-effect:non-scaling-stroke;fill:none}
.map .orgdot{fill:var(--fg)}
.map .dock{fill:var(--fg)}
.map .bot{fill:none;stroke:var(--fg);stroke-width:1.5;stroke-dasharray:3 3;vector-effect:non-scaling-stroke}
.map .corner{fill:var(--bg);stroke:var(--fg);stroke-width:2;vector-effect:non-scaling-stroke;pointer-events:none}
.map .cornerhit{fill:transparent;cursor:pointer}
.map.pick{cursor:crosshair}
.legend .o{width:10px;height:10px;border-radius:2px;display:inline-block;box-sizing:border-box}
.read{min-height:20px}
.btns{display:flex;flex-wrap:wrap;gap:8px}
button{min-height:44px}
button.on{color:var(--fg)}
button.main{background:var(--grid);color:#0B1217;font-weight:600;width:100%}
button.main:disabled,button:disabled{opacity:.45;cursor:default}
button.wide{width:100%}
.zl{display:flex;flex-direction:column;gap:4px}
.zl button{display:flex;justify-content:space-between;align-items:center;gap:16px;text-align:left;width:100%;background:var(--chip);color:var(--fg);border:2px solid transparent}
.zl button.cur{border-color:var(--fg)}
.zl button .st{font-size:12px;color:var(--mut);white-space:nowrap}
.zl button.gone .nm{text-decoration:line-through;color:var(--mut)}
.opts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.opts button{border:2px solid transparent;background:var(--chip)}
.opts button.cur{border-color:var(--fg)}
.form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.fld{display:flex;flex-direction:column;gap:4px;min-width:0}
.fld span{font-size:13px;color:var(--mut)}
.fld input{font:inherit;font-size:16px;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--ln);background:transparent;color:var(--fg);width:100%;box-sizing:border-box;font-variant-numeric:tabular-nums}
.fld input:focus-visible,.fld select:focus-visible{outline:2px solid var(--grid)}
.fld select{font:inherit;font-size:16px;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--ln);background:var(--card,transparent);color:var(--fg);width:100%;box-sizing:border-box}
.fld input[type=range]{padding:0;border:0;accent-color:var(--grid)}
.fld input.bad{border-color:var(--bad)}
.msg{font-size:14px;line-height:1.4}
.msg.err{color:var(--bad)}
.msg.ok{color:var(--bat)}
.grp{display:flex;flex-direction:column;gap:16px;margin-top:4px}
`;

class RobotKaartCard extends TB.Base {
  setConfig(c) {
    if (!c || !c.entity) throw new Error('Geef entity op (de vacuum-entiteit van de robot)');
    this._c = { map: c.entity.replace(/^vacuum\./, 'image.') + '_map', ...c };
    this.S = { loading: true, zones: [], sel: null, pick: false, corners: [], n: 0, wmode: false, wsel: null, outl: null, outl0: null, wsaved: null, wauto: false, rooms: [], rmatch: [], rsel: null, rsplit: null, rsure: null, ov: null, cal: null, open: openState() };
  }
  // Base hertekent elke 10 s; hier niet, want dat breekt slepen en typen af
  set hass(h) { this._h = h; if (!this._started) { this._started = true; this._draw(); this.load(false, true); } else this.chips(); }
  // alleen bij een andere breedte opnieuw tekenen: de hoogte verandert al als het toetsenbord opent
  connectedCallback() {
    // concept meteen wegschrijven als de pagina verdwijnt of naar de achtergrond gaat
    this._flush = () => { clearTimeout(this._dt); this.draftSave(); }; window.addEventListener('pagehide', this._flush); document.addEventListener('visibilitychange', this._flush);
    this._ro = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w === this._w) return; this._w = w; if (!this._drag && this.shadowRoot && this._started) this._draw(); }); this._ro.observe(this); }
  disconnectedCallback() { if (this.S?.ov?.url) { URL.revokeObjectURL(this.S.ov.url); this.S.ov = null; this.S.ovLoaded = false; } this._flush?.(); window.removeEventListener('pagehide', this._flush); document.removeEventListener('visibilitychange', this._flush); this._ro?.disconnect(); if (this.S?.mapUrl) URL.revokeObjectURL(this.S.mapUrl); }
  getCardSize() { return 12; }

  // ---- gegevens ---------------------------------------------------------
  async call(service, data) {
    const r = await this._h.connection.sendMessagePromise({ type: 'call_service', domain: 'ecovacs', service, service_data: data || {}, target: { entity_id: this._c.entity }, return_response: true });
    return r.response[this._c.entity];
  }
  async load(keepMsg, withDraft) {
    const S = this.S;
    S.loading = true; S.err = null; if (!keepMsg) S.msg = null; this._draw();
    try {
      const [data, outl] = await Promise.all([this.call('get_map_zones', { types: [...Object.keys(LAYERS), 'ar'] }), this.call('get_map_outlines').catch(() => null), this.loadMaps()]);
      // de robot kan meer kaarten hebben (verdiepingen): alles hieronder hoort bij de kaart die hij nu gebruikt
      if (S.mapId !== data.map_id) { S.origin = null; if (S.mapUrl) URL.revokeObjectURL(S.mapUrl); S.mapUrl = null; S.vb = null; S.sel = null; S.wsel = null; S.wsaved = null; S.wauto = false; if (S.ov?.url) URL.revokeObjectURL(S.ov.url); S.ov = null; S.ovLoaded = false; S.cal = null; }
      S.mapId = data.map_id;
      // kameromtrekken ('muren'); ontbreken ze, dan doet alleen dat onderdeel niet mee
      const ok = outl && String(outl.map_id) === String(data.map_id) && Array.isArray(outl.rooms) && outl.rooms.length;
      S.outl0 = ok ? outl.rooms : null; S.outl = ok ? cloneRooms(outl.rooms) : null;
      if (S.outl && !wallsOf(S.outl).some(w => w.id === S.wsel)) S.wsel = null;
      await Promise.all([S.mapUrl ? null : this.loadMap(), S.origin ? null : this.loadPrefs()]);
      // het nulpunt moet er zijn voordat er opnieuw getekend kan worden (tekenen kan tijdens het wachten hieronder)
      if (!S.origin) this.defaultOrigin();
      if (!S.ovLoaded) { S.ovLoaded = true; await this.ovLoad(); }
      S.dock = Array.isArray(data.dock) ? data.dock[0] : data.dock;
      S.robot = data.robot;
      S.zones = data.zones.filter(z => z.points && LAYERS[z.type]).map(z => { const sub = z.type === 'ct' ? String((z.meta || [])[0] ?? '1') : null; const orig = z.points.map(p => [p[0], p[1]]); return { key: z.type + z.id, id: z.id, type: z.type, s: shapeFromPoints(z.points, z.type), orig, parts: [{ id: z.id, pts: orig }], sub, sub0: sub, del: false }; });
      // een ronde no-go-zone staat op de robot als drie rechthoeken: hier weer één zone
      for (const g of findRound(S.zones.filter(z => z.type === 'vw' && z.s.shape === 'rect').map(z => ({ id: z.id, pts: z.orig })))) {
        const parts = g.ids.map(id => S.zones.find(z => z.type === 'vw' && z.id === id)), at = S.zones.indexOf(parts[0]);
        const zone = { key: 'vw' + g.ids[0], id: g.ids[0], type: 'vw', s: g.s, parts: parts.map(q => ({ id: q.id, pts: q.orig })), sub: null, sub0: null, del: false };
        // staan de rechthoeken er net anders (in de app verschoven), dan telt de zone als gewijzigd en zet opslaan ze recht
        zone.orig = g.exact ? circleRects(g.s).flat() : parts.flatMap(q => q.orig);
        S.zones.splice(at, 1, zone); S.zones = S.zones.filter(z => !parts.slice(1).includes(z));
      }
      // kamers: [id, naam, soort, .., .., x, y, ...]; de naam is leeg zolang je hem in de app niet hebt gewijzigd
      S.rooms = parseRooms(data.zones); S.rmatch = matchRooms(S.outl0, S.rooms);
      if (!S.rooms.some(r => r.id === S.rsel)) { S.rsel = null; S.rsplit = null; }
      if (!S.zones.some(z => z.key === S.sel)) S.sel = null;
      if (!S.origin) this.defaultOrigin();
      if (withDraft) this.draftApply();
    } catch (e) { S.err = 'Kaartgegevens ophalen lukt niet: ' + (e.message || e.code || e); }
    S.loading = false; this._draw();
  }
  async loadMap() {
    const S = this.S, st = this._h.states[this._c.map];
    if (!st || !st.attributes.entity_picture) throw new Error('kaartbeeld ' + this._c.map + ' niet gevonden');
    const txt = await (await fetch(st.attributes.entity_picture)).text();
    const doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), svg = doc.documentElement;
    const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || vb.some(isNaN)) throw new Error('kaartbeeld heeft geen bruikbare maat');
    // hoekpunten van de muren, om het nulpunt op te laten klikken
    const seen = new Set(); S.corners = [];
    svg.querySelectorAll('g.o path').forEach(p => pathPoints(p.getAttribute('d') || '').forEach(([x, y]) => {
      const k = Math.round(x) + ',' + Math.round(y); if (seen.has(k)) return; seen.add(k); S.corners.push([Math.round(x * MM), Math.round(-y * MM)]); }));
    // de kaart tekent zones, spoor en robot zelf ook; die komen hier uit de eigen lagen
    svg.querySelectorAll('g.w, path[transform^="scale(0.2"], use').forEach(n => n.remove());
    // met kameromtrekken tekent de kaart de muren zelf (ook verplaatste); anders blijven die van het kaartbeeld staan
    if (S.outl) svg.querySelectorAll('g.o').forEach(n => n.remove());
    // ruimte links en onder voor de maatlabels
    const pad = 4, lab = 16; S.vb = { x: vb[0] - lab, y: vb[1] - pad, w: vb[2] + lab + pad, h: vb[3] + pad + lab * 0.6 }; S.img = { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
    S.mapUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  }
  async loadMaps() {
    // lijst van kaarten op de robot, alleen voor de naam en de melding bij meer kaarten
    try { const r = await this.call('raw_command', { command: 'getCachedMapInfo', params: {} }), info = r?.resp?.body?.data?.info; // lege plekken (niet opgebouwd, id 0) tellen niet mee
      this.S.maps = Array.isArray(info) ? info.filter(m => m.mid && String(m.mid) !== '0' && m.built != 0).map(m => ({ id: String(m.mid), name: m.name || '', using: m.using == 1 })) : []; }
    catch (e) { this.S.maps = this.S.maps || []; }
  }
  mapName() { const S = this.S, m = (S.maps || []).find(q => q.id === String(S.mapId)), i = (S.maps || []).indexOf(m); return m ? (m.name || 'Kaart ' + (i + 1)) : 'Kaart ' + (S.mapId || ''); }
  // per kaart bewaard: { <entity>: { maps: { <kaart-id>: { nulpunt, walls: bewaarde muren, autoWalls } } } }
  async loadPrefs() {
    try { const r = await this._h.connection.sendMessagePromise({ type: 'frontend/get_user_data', key: 'robotkaart' }); const e = r?.value?.[this._c.entity], o = e?.maps?.[this.S.mapId]; if (o && Number.isFinite(o.x) && Number.isFinite(o.y)) this.S.origin = { x: o.x, y: o.y, dx: o.dx < 0 ? -1 : 1, dy: o.dy < 0 ? -1 : 1 };
      // bewaarde muren horen bij dezelfde kaart
      this.S.wsaved = o?.walls && Array.isArray(o.walls.rooms) ? o.walls : null; this.S.wauto = !!o?.autoWalls; }
    catch (e) { /* geen voorkeur opgeslagen */ }
  }
  savePrefs() {
    const S = this.S, id = S.mapId, o = { ...S.origin, ...(S.wsaved ? { walls: S.wsaved } : {}), autoWalls: !!S.wauto };
    this._h.connection.sendMessagePromise({ type: 'frontend/get_user_data', key: 'robotkaart' }).catch(() => null).then(r => { const v = r?.value || {}, e = v[this._c.entity] || {};
      return this._h.connection.sendMessagePromise({ type: 'frontend/set_user_data', key: 'robotkaart', value: { ...v, [this._c.entity]: { maps: { ...(e.maps || {}), [id]: o } } } }); }).catch(() => null);
  }
  // hoeken waar je het nulpunt op kunt zetten: die van de getekende muren
  cornerList() { const S = this.S; if (!S.outl) return S.corners; const seen = new Set(), out = [];
    for (const r of S.outl) for (const q of r.points) { const k = q[0] + ',' + q[1]; if (!seen.has(k)) { seen.add(k); out.push([q[0], q[1]]); } } return out; }
  defaultOrigin() {
    // hoek linksonder van de plattegrond: daar meet je vanaf twee muren
    const c = this.cornerList(); if (!c.length) { this.S.origin = { x: 0, y: 0, dx: 1, dy: 1 }; return; }
    const minX = Math.min(...c.map(p => p[0])), minY = Math.min(...c.map(p => p[1]));
    const best = c.reduce((a, p) => Math.hypot(p[0] - minX, p[1] - minY) < Math.hypot(a[0] - minX, a[1] - minY) ? p : a);
    this.S.origin = { x: best[0], y: best[1], dx: 1, dy: 1 };
  }

  // ---- omrekenen --------------------------------------------------------
  u(x, y) { const o = this.S.origin; return [o.dx * (x - o.x) / 10, o.dy * (y - o.y) / 10]; }          // robot-mm -> cm vanaf nulpunt
  r(ux, uy) { const o = this.S.origin; return [o.x + o.dx * ux * 10, o.y + o.dy * uy * 10]; }          // cm vanaf nulpunt -> robot-mm
  fields(z) {
    const s = z.s, o = this.S.origin, b = bbox(s);
    if (s.shape === 'circle') { const [x, y] = this.u(s.cx, s.cy); return { x, y, d: s.r / 5 }; }
    if (s.shape === 'line') { const [x, y] = this.u(s.x1, s.y1), [x2, y2] = this.u(s.x2, s.y2); return { x, y, x2, y2 }; }
    const [ax, ay] = this.u(o.dx > 0 ? b.x1 : b.x2, o.dy > 0 ? b.y1 : b.y2);
    return { x: ax, y: ay, w: (b.x2 - b.x1) / 10, h: (b.y2 - b.y1) / 10 };
  }
  setField(z, f, v) {
    const s = z.s, o = this.S.origin, cur = this.fields(z);
    if (s.shape === 'circle') {
      if (f === 'd') { if (v * 10 < MIN) return 'Diameter is minstens ' + MIN / 10 + ' cm.'; s.r = Math.round(v * 5); }
      else { const [x, y] = this.r(f === 'x' ? v : cur.x, f === 'y' ? v : cur.y); s.cx = Math.round(x); s.cy = Math.round(y); }
      return null;
    }
    if (s.shape === 'line') {
      const n = { ...cur, [f]: v }, [ax, ay] = this.r(n.x, n.y), [bx, by] = this.r(n.x2, n.y2);
      if (Math.hypot(bx - ax, by - ay) < MIN) return 'Een lijn is minstens ' + MIN / 10 + ' cm lang.';
      Object.assign(s, { x1: Math.round(ax), y1: Math.round(ay), x2: Math.round(bx), y2: Math.round(by) }); return null;
    }
    if ((f === 'w' || f === 'h') && v * 10 < MIN) return (f === 'w' ? 'Breedte' : 'Diepte') + ' is minstens ' + MIN / 10 + ' cm.';
    const n = { ...cur, [f]: v }, [px, py] = this.r(n.x, n.y), w = n.w * 10, h = n.h * 10;
    const x1 = o.dx > 0 ? px : px - w, y1 = o.dy > 0 ? py : py - h;
    if (s.shape === 'rect') Object.assign(s, { x1: Math.round(x1), x2: Math.round(x1 + w), y1: Math.round(y1), y2: Math.round(y1 + h) });
    else { const b = bbox(s); z.s = moveShape(s, Math.round(x1 - b.x1), Math.round(y1 - b.y1)); }
    return null;
  }
  // de punten zoals ze op de robot horen te staan; een ronde no-go-zone is drie rechthoeken
  isRound(z) { return z.type === 'vw' && z.s.shape === 'circle'; }
  zonePts(z) { return this.isRound(z) ? circleRects(z.s).flat() : pointsFromShape(z.s, z.type); }
  // een ronde zone uit een oudere versie staat nog als veelhoek op de robot, en die negeert hij
  legacy(z) { return this.isRound(z) && z.id != null && z.parts.length !== 3; }
  changed(z) { if (!LAYERS[z.type].edit) return false; return z.del ? z.id != null : z.id == null || z.sub !== z.sub0 || !samePts(this.zonePts(z), z.orig); }
  pending() { return this.S.zones.filter(z => this.changed(z)); }
  wallsChanged() { const S = this.S; return !!(S.outl && S.outl0 && !sameRooms(S.outl, S.outl0)); }
  pendN() { return this.pending().length + (this.wallsChanged() ? 1 : 0); }
  // positie van een muur in cm vanaf het nulpunt, en terug
  wallPos(w) { const o = this.S.origin; return w.axis === 'x' ? o.dx * (w.at - o.x) / 10 : o.dy * (w.at - o.y) / 10; }
  wallMm(w, cm) { const o = this.S.origin; return Math.round(w.axis === 'x' ? o.x + o.dx * cm * 10 : o.y + o.dy * cm * 10); }
  wallSel() { const S = this.S; return S.outl && S.wsel ? wallsOf(S.outl).find(w => w.id === S.wsel) : null; }
  // dezelfde muur terugvinden nadat hij verschoven is
  wallAfter(w, at) { const q = wallsOf(this.S.outl).find(v => v.axis === w.axis && v.at === at && v.from <= w.from && v.to >= w.to); return q ? q.id : null; }
  wallsFit() { const S = this.S; return !!(S.wsaved && S.outl0 && sameShape(S.wsaved.rooms, S.outl0)); }
  label(z) { return z.id != null ? LAYERS[z.type].name + ' ' + z.id : LAYERS[z.type].nw + ' ' + z.n; }
  status(z) { if (z.del) return 'wordt verwijderd'; const c = this.changed(z); return (c ? (z.id == null ? 'nieuw · ' : this.legacy(z) ? 'wordt omgezet · ' : 'gewijzigd · ') : '') + (z.type === 'ct' ? carpetName(z.sub).toLowerCase() + ' · ' : '') + this.size(z); }
  size(z) { const s = z.s, b = bbox(s); if (s.shape === 'line') return 'lijn ' + nl(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / 10, 0) + ' cm'; return s.shape === 'circle' ? 'rond ' + nl(s.r / 5, 0) + ' cm' : nl((b.x2 - b.x1) / 10, 0) + ' × ' + nl((b.y2 - b.y1) / 10, 0) + ' cm'; }

  // ---- tekenen ----------------------------------------------------------
  svgShape(s, cls, extra = '') {
    if (s.shape === 'line') return `<line class="${cls}" x1="${s.x1 / MM}" y1="${-s.y1 / MM}" x2="${s.x2 / MM}" y2="${-s.y2 / MM}" ${extra}/><line class="hitl" x1="${s.x1 / MM}" y1="${-s.y1 / MM}" x2="${s.x2 / MM}" y2="${-s.y2 / MM}"/>`;
    if (s.shape === 'rect') return `<rect class="${cls}" x="${s.x1 / MM}" y="${-s.y2 / MM}" width="${(s.x2 - s.x1) / MM}" height="${(s.y2 - s.y1) / MM}" ${extra}/>`;
    if (s.shape === 'circle') return `<circle class="${cls}" cx="${s.cx / MM}" cy="${-s.cy / MM}" r="${s.r / MM}" ${extra}/>`;
    return `<polygon class="${cls}" points="${s.pts.map(p => p[0] / MM + ',' + -p[1] / MM).join(' ')}" ${extra}/>`;
  }
  handles(z) {
    const s = z.s, b = bbox(s);
    if (s.shape === 'rect') return [['nw', b.x1, b.y2], ['ne', b.x2, b.y2], ['se', b.x2, b.y1], ['sw', b.x1, b.y1]];
    if (s.shape === 'circle') return [['r', s.cx + s.r, s.cy]];
    if (s.shape === 'line') return [['a', s.x1, s.y1], ['b', s.x2, s.y2]];
    return [];
  }
  dyn() {
    // alles wat tijdens slepen verandert
    const S = this.S, upp = this._upp || 0.3, o = S.origin, out = [], carpets = [], carpetsTop = [];
    for (const z of S.zones) {
      const L = LAYERS[z.type], b = bbox(z.s), sel = z.key === S.sel;
      if (!L.edit) { out.push(`<g class="zone ro">${this.svgShape(z.s, 'shp')}</g>`); continue; }
      const g = `<g class="zone t-${z.type}${sel ? ' sel' : ''}${z.del ? ' del' : ''}${z.sub === '3' ? ' noacc' : ''}" data-zone="${z.key}">${this.svgShape(z.s, 'shp')}` +
        (z.type !== 'ct' && (b.x2 - b.x1) / MM > 18 * upp && (b.y2 - b.y1) / MM > 18 * upp ? `<text x="${(b.x1 + b.x2) / 2 / MM}" y="${-(b.y1 + b.y2) / 2 / MM}">${z.id != null ? z.id : 'nieuw'}</text>` : '') + `</g>`;
      // tapijten liggen onder de no-go-zones, het geselecteerde tapijt bovenop de andere tapijten
      if (z.type === 'ct') (sel ? carpetsTop : carpets).push(g); else out.push(g);
    }
    out.unshift(...carpets, ...carpetsTop);
    // muren komen uit de kameromtrekken van de robot: het kaartbeeld van de integratie volgt verplaatste muren niet
    // muurstukken dik, deuren open, een grens zonder muur (splitslijn) als lichte stippellijn
    const rs = this.roomSel(), rp = rs && !S.wmode ? this.roomPoly(rs) : null;
    if (rp) out.push(`<path class="rsel" d="M${rp.map(q => q[0] / MM + ' ' + -q[1] / MM).join('L')}Z"/>`);
    if (S.outl) for (const g of wallSegs(S.outl)) if (g.type !== 'door') out.push(`<line class="wall${g.type === 'split' ? ' split' : ''}" x1="${g.x1 / MM}" y1="${-g.y1 / MM}" x2="${g.x2 / MM}" y2="${-g.y2 / MM}"/>`);
    if (S.outl && S.wmode) for (const w of wallsOf(S.outl)) {
      const X = w.axis === 'x', c = `x1="${(X ? w.at : w.from) / MM}" y1="${-(X ? w.from : w.at) / MM}" x2="${(X ? w.at : w.to) / MM}" y2="${-(X ? w.to : w.at) / MM}"`;
      out.push((w.id === S.wsel ? `<line class="wall selw" ${c}/>` : '') + `<line class="hitw" data-wall="${w.id}" style="cursor:${X ? 'ew' : 'ns'}-resize" ${c}/>`);
    }
    if (S.rsplit?.line) { const [a, b] = S.rsplit.line; out.push(`<line class="cut" x1="${a[0] / MM}" y1="${-a[1] / MM}" x2="${b[0] / MM}" y2="${-b[1] / MM}"/>`); }
    if (S.cal && S.cal.pts.length) { const [cx, cy] = S.cal.pts[1] || applySim(this.ovM(), ...S.cal.pts[0]); out.push(`<circle class="calp" cx="${cx}" cy="${cy}" r="${5 * upp}"/>`); }
    const z = S.zones.find(q => q.key === S.sel);
    // wat de robot echt afsluit bij een ronde zone
    if (z && !z.del && this.isRound(z)) for (const r of circleRects(z.s)) out.push(`<path class="cov" d="M${r.map(q => q[0] / MM + ' ' + -q[1] / MM).join('L')}Z"/>`);
    if (z && !z.del && !S.pick && !S.wmode) for (const [h, x, y] of this.handles(z))
      out.push(`<circle class="hit" data-h="${h}" cx="${x / MM}" cy="${-y / MM}" r="${22 * upp}"/><circle class="hnd" cx="${x / MM}" cy="${-y / MM}" r="${6 * upp}"/>`);
    if (o) { const a = 14 * upp, x = o.x / MM, y = -o.y / MM;
      out.push(`<path class="org" d="M${x} ${y}h${o.dx * a * 2}M${x} ${y}v${-o.dy * a * 2}"/><circle class="orgdot" cx="${x}" cy="${y}" r="${4 * upp}"/>`); }
    if (S.pick || (S.cal && S.cal.pts.length === 1)) for (const [x, y] of this.cornerList())
      out.push(`<circle class="cornerhit" data-corner="${x},${y}" cx="${x / MM}" cy="${-y / MM}" r="${22 * upp}"/><circle class="corner" cx="${x / MM}" cy="${-y / MM}" r="${5 * upp}"/>`);
    return out.join('');
  }
  grid() {
    const S = this.S, v = S.vb, o = S.origin, upp = this._upp || 0.3; if (!o) return '';
    let lines = '', labels = '';
    const i = S.img, step = GRID / MM / upp < 34 ? 2 : 1;   // op een smal scherm om de andere lijn een getal
    for (let k = Math.ceil((i.x * MM - o.x) / GRID); o.x + k * GRID <= (i.x + i.w) * MM; k++) { const x = (o.x + k * GRID) / MM; lines += `M${x} ${i.y}v${i.h}`;
      if (k % step === 0) labels += `<text x="${x}" y="${i.y + i.h + 14 * upp}" text-anchor="middle">${o.dx * k * GRID / 10}</text>`; }
    for (let k = Math.ceil((-(i.y + i.h) * MM - o.y) / GRID); o.y + k * GRID <= -i.y * MM; k++) { const y = -(o.y + k * GRID) / MM; lines += `M${i.x} ${y}h${i.w}`;
      if (k % step === 0) labels += `<text x="${i.x - 5 * upp}" y="${y}" text-anchor="end" dominant-baseline="central">${o.dy * k * GRID / 10}</text>`; }
    return `<path class="gridl" d="${lines}"/>${labels}`;
  }
  render(h) {
    const S = this.S, st = h.states[this._c.entity], name = st?.attributes?.friendly_name || this._c.entity;
    const head = `<div class="head"><div><span class="eyebrow">Robotstofzuiger ${esc(name)}</span><h1>Kaart bewerken</h1></div><div class="chips" id="chips">${this.chipsHtml()}</div></div>`;
    if (S.err) return `<style>${CSS}</style>${head}<div class="card"><div class="msg err">⚠ ${esc(S.err)}</div><div class="btns"><button class="on" data-a="reload">Opnieuw proberen</button></div></div>`;
    if (!S.vb) return `<style>${CSS}</style>${head}<div class="card"><div class="sub">Kaart laden…</div></div>`;
    const v = S.vb, i = S.img, upp = this._upp || 0.3;
    const map = `<div class="card"><div class="head"><span class="lbl">Plattegrond (cm vanaf nulpunt)</span><div class="legend">
<span><i class="o" style="background:color-mix(in srgb,var(--bad) 30%,transparent);border:2px solid var(--bad)"></i>no-go</span>
<span><i class="o" style="background:color-mix(in srgb,var(--mut) 20%,transparent);border:1px dashed var(--mut)"></i>tapijt</span>
<span><i class="o" style="background:color-mix(in srgb,var(--mut) 20%,transparent);border:1px dashed var(--bad)"></i>tapijt zonder toegang</span>
<span><i class="o" style="background:var(--fg)"></i>laadstation</span>
<span><i class="o" style="border:1.5px dashed var(--fg);border-radius:50%"></i>robot</span>
<span><i class="l"></i>muur</span>
<span><i class="l d"></i>kamergrens</span>
<span>✛ nulpunt</span></div></div>
<svg class="map${S.pick ? ' pick' : ''}${S.wmode ? ' walls' : ''}${S.cal || S.rsplit ? ' aim' : ''}" viewBox="${v.x} ${v.y} ${v.w} ${v.h}" style="--fs:${11 * upp}px" role="img" aria-label="Plattegrond met zones">
<image href="${S.mapUrl}" x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}"/>
<g id="ovl">${this.ovSvg()}</g>
<g id="grid">${this.grid()}</g>
${(S.rooms || []).map(r => `<text class="room" x="${r.x / MM}" y="${-r.y / MM}">${esc(r.name)}</text>`).join('')}
${S.dock ? `<rect class="dock" x="${S.dock.x / MM - 4 * upp}" y="${-S.dock.y / MM - 4 * upp}" width="${8 * upp}" height="${8 * upp}" rx="${1.5 * upp}"/>` : ''}
${S.robot ? `<circle class="bot" cx="${S.robot.x / MM}" cy="${-S.robot.y / MM}" r="${ROBOT_R / MM}"/>` : ''}
<g id="dyn">${this.dyn()}</g></svg>
${(S.maps || []).length > 1 ? `<div class="sub">Je bewerkt ${esc(this.mapName())}, de kaart die de robot nu gebruikt. Een andere kaart bewerk je door er in de Ecovacs-app naar te wisselen en hier opnieuw op te halen.</div>` : ''}
<div class="sub read num" id="read">${S.pick ? 'Tik op een hoek van een muur, of op een andere plek op de kaart.' : S.loading ? 'Bezig…' : this.hint()}</div></div>`;
    return `<style>${CSS}</style>${head}<div class="cols">${map}<div class="side" id="side">${this.side()}</div></div>`;
  }
  hint() { const S = this.S; return S.cal ? CAL[S.cal.pts.length] : S.rsplit ? 'Tik in de kamer op de plek waar de splitslijn moet komen.' : S.wmode ? 'Sleep een muur haaks op zichzelf, of tik hem aan en vul de positie in.' : 'Sleep een zone, tapijt of hoekpunt, of vul de maten in.'; }
  // ---------- kamers
  roomSel() { return this.S.rooms.find(r => r.id === this.S.rsel) || null; }
  roomPoly(r) { const S = this.S, i = S.rmatch[S.rooms.indexOf(r)]; return S.outl0 && i >= 0 ? S.outl0[i].points : null; }
  roomCard() {
    const S = this.S; if (!S.rooms.length) return '';
    const busy = S.loading || S.saving, pend = this.pendN() > 0, off = busy || pend ? 'disabled' : '', r = this.roomSel(), poly = r && this.roomPoly(r);
    const rows = S.rooms.map(q => `<button class="${q.id === S.rsel ? 'cur' : ''}" data-rsel="${q.id}" title="Selecteer deze kamer"><span class="nm">${esc(q.name)}</span><span class="st">${esc(ROOMS[q.type] || 'Kamer')}</span></button>`).join('');
    let form = '';
    if (r) { const sp = S.rsplit, nb = r.nb.map(id => S.rooms.find(q => q.id === id)).filter(Boolean);
      form = `<div class="grp"><span class="lbl">${esc(r.name)}</span>
<div class="form"><label class="fld"><span>Naam</span><input data-rf="name" maxlength="20" autocomplete="off" value="${esc(r.own || r.name)}"></label>
<label class="fld"><span>Soort</span><select data-rf="type">${ROOMS.map((n, i) => `<option value="${i}" ${i === r.type ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
<div class="msg err" id="rerr" hidden></div>
<div class="btns"><button class="on" data-a="rname" ${off}>Naam opslaan</button></div></div>
<div class="grp"><span class="lbl">Splitsen</span>
${poly ? `<div class="sub">Kies de richting en tik in de kamer op de plek van de lijn. De lijn loopt van rand tot rand.</div>
<div class="btns"><button class="on" data-a="rsplit:y" aria-pressed="${sp?.axis === 'y'}" ${off}>Horizontaal</button><button class="on" data-a="rsplit:x" aria-pressed="${sp?.axis === 'x'}" ${off}>Verticaal</button></div>
${sp?.line ? `<div class="form"><label class="fld"><span>Positie ${sp.axis === 'y' ? 'Y' : 'X'} (cm)</span><input data-rf="pos" inputmode="decimal" autocomplete="off" value="${nl(this.cutPos())}"></label></div>
<div class="msg err" id="perr" hidden></div>
<div class="btns"><button class="on" data-a="rdo" ${off}>${S.rsure === 'split' ? 'Zeker? Tik nogmaals' : 'Hier splitsen'}</button><button class="on" data-a="rsplit:" ${busy ? 'disabled' : ''}>Annuleren</button></div>` : ''}` : '<div class="sub">Van deze kamer is de omtrek niet te bepalen, dus splitsen kan hier niet.</div>'}</div>
<div class="grp"><span class="lbl">Samenvoegen</span>
${nb.length ? `<div class="btns">${nb.map(q => `<button class="on" data-a="rmerge:${q.id}" ${off}>${S.rsure === 'merge' + q.id ? 'Zeker? Tik nogmaals' : 'Met ' + esc(q.name)}</button>`).join('')}</div>` : '<div class="sub">Deze kamer grenst aan geen andere kamer.</div>'}</div>`; }
    return fold(S, 'rooms', 'Kamers', `<div class="zl">${rows}</div>${form}
<div class="sub">${pend ? 'Sla eerst je wijzigingen op of gooi ze weg; daarna kun je kamers aanpassen.' : 'Splitsen, samenvoegen en hernoemen gaan meteen naar de robot. De robot zet daarbij de muren van de betrokken kamers terug naar zijn eigen meting; de andere kamers houden hun muren.'}</div>`);
  }
  cutPos() { const S = this.S, sp = S.rsplit, o = S.origin; return sp.axis === 'y' ? o.dy * (sp.line[0][1] - o.y) / 10 : o.dx * (sp.line[0][0] - o.x) / 10; }
  // zet de splitslijn door (x, y) in de gekozen kamer; false als dat punt er niet in ligt
  cutAt(x, y) { const S = this.S, r = this.roomSel(), poly = r && this.roomPoly(r); if (!poly || !S.rsplit) return false;
    const line = splitLine(poly, x, y, S.rsplit.axis); if (!line) return false; S.rsplit.line = line; S.rsplit.pt = [x, y]; S.rsure = null; return true; }
  async roomOp(subsets, touched, okText) {
    const S = this.S, r0 = this.roomSel(); if (S.saving || this.pendN()) return;
    S.saving = true; S.msg = null; this.paint();
    try {
      const now = await this.call('get_map_zones', { types: ['ar'] });
      if (String(now.map_id) !== String(S.mapId)) throw new Error('de robot gebruikt intussen een andere kaart. Er is niets veranderd.');
      const before = { outl: S.outl0, rooms: S.rooms }, cmd = async sub => { const r = await this.call('raw_command', { command: 'setMapSet_V2', params: { mid: S.mapId, subsets: sub } }), b = r?.resp?.body;
        if (!b || b.code !== 0) throw new Error(!b ? 'geen antwoord van de robot.' : b.msg === 'split fail' ? 'de robot kan hier niet splitsen. De lijn moet de kamer in twee stukken vloer verdelen.' : 'de robot weigert het (' + b.code + ' ' + b.msg + ').'); };
      await cmd(subsets);
      let extra = '';
      // splitsen en samenvoegen wissen de naam van de kamer die overblijft: zet die terug
      if (touched.length && r0 && r0.own && String(touched[0]) === r0.id) await cmd([{ act: 'rename', mssid: r0.id, type: 'ar', name: r0.own, subtype: String(r0.type) }]);
      if (before.outl) {
        const [z, o] = await Promise.all([this.call('get_map_zones', { types: ['ar'] }), this.call('get_map_outlines')]);
        if (Array.isArray(o.rooms) && o.rooms.length) {
          const g = graft(before, { outl: o.rooms, rooms: parseRooms(z.zones) }, touched);
          if (!sameRooms(g, o.rooms)) { await this.call('set_map_outlines', { map_id: S.mapId, rooms: g }); extra = touched.length ? ' De muren van de andere kamers zijn teruggezet.' : ' De muren zijn teruggezet.'; }
          if (S.wsaved && touched.length) { S.wsaved = { t: Date.now(), rooms: g }; this.savePrefs(); extra += ' De bewaarde muren zijn bijgewerkt.'; }
        }
      }
      S.msg = { ok: true, t: okText + extra };
    } catch (e) { S.msg = { ok: false, t: 'Niet gelukt: ' + (e.message || e.code || e) + ' Hieronder staat wat de robot nu heeft.' }; }
    S.saving = false; S.rsplit = null; S.rsure = null; await this.load(true);
  }
  // ---------- tekening over de kaart
  ovKey() { return this._c.entity + '-' + this.S.mapId; }
  async ovLoad() {
    const S = this.S;
    try { const rec = await idbDo('readonly', st => st.get(this.ovKey())); if (!rec || !rec.blob) return;
      let p = {}; try { p = JSON.parse(localStorage.getItem('robotkaart-overlay-' + this.ovKey())) || {}; } catch (e) { p = {}; }
      S.ov = { url: URL.createObjectURL(rec.blob), w: rec.w, h: rec.h, m: p.m && Number.isFinite(p.m.a) ? p.m : null, op: Number.isFinite(p.op) ? p.op : 0.5, show: p.show !== false };
    } catch (e) { S.ov = null; }
  }
  ovStore() { const o = this.S.ov; try { localStorage.setItem('robotkaart-overlay-' + this.ovKey(), JSON.stringify({ m: o.m, op: o.op, show: o.show })); } catch (e) { /* geen opslag */ } }
  // plaatsing: afbeeldingspunten -> kaarteenheden; zonder uitlijning passend in beeld
  ovM() { const S = this.S, o = S.ov; if (o.m) return o.m; const k = Math.min(S.vb.w / o.w, S.vb.h / o.h); return { a: k, b: 0, tx: S.vb.x + (S.vb.w - o.w * k) / 2, ty: S.vb.y + (S.vb.h - o.h * k) / 2 }; }
  ovSvg() { const S = this.S, o = S.ov; if (!o || !S.vb || (!o.show && !S.cal)) return ''; const m = this.ovM();
    return `<image href="${o.url}" width="${o.w}" height="${o.h}" transform="matrix(${m.a} ${m.b} ${-m.b} ${m.a} ${m.tx} ${m.ty})" opacity="${S.cal ? Math.max(o.op, 0.6) : o.op}" style="pointer-events:none" preserveAspectRatio="none"/>`; }
  async ovPick(file) {
    const S = this.S; if (!file) return;
    try { const bmp = await createImageBitmap(file), w = bmp.width, h = bmp.height; bmp.close?.();
      await idbDo('readwrite', st => st.put({ blob: file, w, h, name: file.name }, this.ovKey()));
      if (S.ov?.url) URL.revokeObjectURL(S.ov.url);
      S.ov = { url: URL.createObjectURL(file), w, h, m: null, op: 0.5, show: true }; this.ovStore(); S.cal = null;
      S.msg = { ok: true, t: 'Tekening geladen. Draai hem goed en kies Uitlijnen.' };
    } catch (e) { S.msg = { ok: false, t: 'Deze afbeelding kan ik niet openen. Kies een PNG- of JPG-bestand.' }; }
    this._draw();
  }
  ovCard() {
    const S = this.S, o = S.ov, busy = S.loading || S.saving;
    const pick = `<input type="file" id="ovfile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>`;
    if (!o) return fold(S, 'ov', 'Tekening', `<div class="sub">Leg een plattegrond of bouwtekening half doorzichtig over de kaart. De afbeelding blijft in deze browser en gaat niet naar Home Assistant.</div>
<div class="btns"><button class="on" data-a="ovpick" ${busy ? 'disabled' : ''}>Afbeelding kiezen</button></div>${pick}`);
    return fold(S, 'ov', 'Tekening', `${S.cal ? `<div class="sub">Stap ${S.cal.pts.length + 1} van 3. ${CAL[S.cal.pts.length]}</div><div class="btns">${S.cal.pts.length === 2 ? '<button class="on" data-a="ovrot">Kwartslag draaien</button>' : ''}<button class="on" data-a="ovcal">${S.cal.pts.length === 2 ? 'Klaar' : 'Uitlijnen stoppen'}</button></div>` : `
<div class="btns"><button class="on" data-a="ovshow" aria-pressed="${o.show}">Tekening tonen: ${o.show ? 'aan' : 'uit'}</button></div>
<div class="form"><label class="fld"><span>Doorzichtigheid</span><input type="range" data-of="op" min="10" max="90" step="5" value="${Math.round(o.op * 100)}" aria-label="Doorzichtigheid van de tekening"></label></div>
<div class="sub">${o.m ? 'De tekening is geplaatst.' : 'De tekening is nog niet geplaatst. Draai hem eerst goed, leg dan één hoek vast en sleep hem op maat.'}</div>
<div class="btns"><button class="on" data-a="ovcal" ${busy ? 'disabled' : ''}>Uitlijnen</button><button class="on" data-a="ovrot">Kwartslag draaien</button></div>
<div class="btns"><button class="on" data-a="ovpick">Andere afbeelding</button><button class="on" data-a="ovdel">${S.rsure === 'ovdel' ? 'Zeker? Tik nogmaals' : 'Tekening weghalen'}</button></div>`}${pick}`);
  }
  wallCard() {
    const S = this.S, busy = S.loading || S.saving;
    if (!S.outl) return fold(S, 'walls', 'Muren', `<div class="sub">De robot geeft van deze kaart geen kameromtrekken, dus muren verplaatsen kan hier niet.</div>`);
    const w = this.wallSel(), wch = this.wallsChanged(), fit = this.wallsFit(), same = fit && sameRooms(S.wsaved.rooms, S.outl);
    const when = S.wsaved ? new Date(S.wsaved.t).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    return fold(S, 'walls', 'Muren', `<div class="sub">${S.wmode ? 'Sleep een muur haaks op zichzelf, of tik hem aan en vul de positie in. Zones en tapijten staan zolang vast.' : 'Muren zijn de randen van de kamers op de kaart van de robot.'}</div>
<div class="btns"><button class="on" data-a="wmode" aria-pressed="${S.wmode}" ${busy ? 'disabled' : ''}>${S.wmode ? 'Klaar met muren' : 'Muren verplaatsen'}</button></div>
${S.wmode && w ? `<div class="grp"><span class="lbl">${w.open ? 'Open grens' : 'Muur'} ${w.axis === 'x' ? 'verticaal' : 'horizontaal'} · ${nl((w.to - w.from) / 10, 0)} cm lang</span>
<div class="form"><label class="fld"><span>Positie ${w.axis === 'x' ? 'X' : 'Y'} (cm)</span><input data-wf="pos" inputmode="decimal" autocomplete="off" value="${nl(this.wallPos(w))}"></label></div>
<div class="msg err" id="werr" hidden></div>${w.open ? '<div class="sub">Dit is een open grens tussen twee kamers (deur of splitslijn), geen muur.</div>' : ''}</div>` : ''}
<div class="grp"><span class="lbl">Bewaarde muren</span>
<div class="sub">${S.wsaved ? 'Bewaard op ' + esc(when) + '.' + (fit ? (same ? ' De kaart staat nu zo.' : '') : ' De kamers zijn sindsdien veranderd, dus deze stand past niet meer. Bewaar de muren opnieuw.') : 'Nog niets bewaard. De robot zet muren terug naar zijn eigen meting als je zones of kamers wijzigt.'}</div>
<div class="btns"><button class="on" data-a="wsave" ${busy || wch ? 'disabled' : ''}>Muren bewaren</button>${S.wsaved ? `<button class="on" data-a="wrestore" ${busy || !fit || same ? 'disabled' : ''}>Bewaarde muren terugzetten</button>` : ''}</div>
${wch ? '<div class="sub">Sla de wijziging eerst op; daarna kun je de muren bewaren.</div>' : ''}
${S.wsaved ? `<div class="btns"><button class="on" data-a="wauto" aria-pressed="${S.wauto}">Na elke opslag terugzetten: ${S.wauto ? 'aan' : 'uit'}</button></div>` : ''}</div>`);
  }
  side() {
    const S = this.S, o = S.origin, z = S.zones.find(q => q.key === S.sel), pend = this.pendN(), busy = S.loading || S.saving;
    const rowsFor = t => S.zones.filter(q => q.type === t).map(q => `<button class="${q.key === S.sel ? 'cur' : ''}${q.del ? ' gone' : ''}" data-sel="${q.key}" title="Selecteer ${q.type === 'ct' ? 'dit tapijt' : 'deze zone'}"><span class="nm">${esc(this.label(q))}</span><span class="st num">${esc(this.status(q))}</span></button>`).join('');
    let form = '';
    if (z && !z.del) { const f = this.fields(z), c = z.s.shape === 'circle';
      const fld = (k, lab, val) => `<label class="fld"><span>${lab}</span><input data-f="${k}" inputmode="decimal" autocomplete="off" value="${nl(val)}"></label>`;
      form = `<div class="grp"><span class="lbl">${esc(this.label(z))} (cm)</span><div class="form">${c
        ? fld('x', 'Midden X', f.x) + fld('y', 'Midden Y', f.y) + fld('d', 'Diameter', f.d)
        : z.s.shape === 'line' ? fld('x', 'Begin X', f.x) + fld('y', 'Begin Y', f.y) + fld('x2', 'Eind X', f.x2) + fld('y2', 'Eind Y', f.y2)
        : fld('x', 'X tot de zone', f.x) + fld('y', 'Y tot de zone', f.y) + fld('w', 'Breedte (langs X)', f.w) + fld('h', 'Diepte (langs Y)', f.h)}</div>
<div class="msg err" id="ferr" hidden></div>${z.type === 'ct' ? `<div class="grp"><span class="lbl">Wat de robot hier doet</span><div class="opts">${CARPET.map(([v, n]) => `<button class="on${z.sub === v ? ' cur' : ''}" data-a="sub:${v}" aria-pressed="${z.sub === v}">${n}</button>`).join('')}</div></div>` : ''}${z.s.shape === 'poly' ? '<div class="sub">Deze zone is een veelhoek: verplaatsen kan, van vorm veranderen niet. De Ecovacs-app toont hem niet.</div>' : ''}${c && z.type === 'vw' ? `<div class="sub">${this.legacy(z) ? 'Deze ronde zone staat nog als veelhoek op de robot, en die negeert hij bij het rijden. Opslaan zet hem om. ' : ''}De robot houdt zich alleen aan rechthoeken. Een ronde zone bestaat daarom uit drie rechthoeken (gestippeld), die tot ${nl(z.s.r * ROUND_OVER / 10, 0)} cm buiten de cirkel steken. In de app zie je die drie los.</div>` : ''}
<div class="btns"><button class="on" data-a="del">${z.type === 'ct' ? 'Tapijt' : 'Zone'} verwijderen</button></div></div>`;
    } else if (z) form = `<div class="grp"><span class="lbl">${esc(this.label(z))}</span><div class="sub">${z.type === 'ct' ? 'Dit tapijt' : 'Deze zone'} wordt bij opslaan verwijderd.</div><div class="btns"><button class="on" data-a="undel">Toch houden</button></div></div>`;
    const layerCard = t => `<div class="card"><span class="lbl">${LAYERS[t].plural}</span>
<div class="zl">${rowsFor(t) || `<div class="sub">Nog geen ${LAYERS[t].plural.toLowerCase()}.</div>`}</div>
<div class="btns">${LAYERS[t].shapes.map(([sh, lab]) => `<button class="on" data-a="add:${t}:${sh}" ${busy ? 'disabled' : ''}>${lab}</button>`).join('')}</div>
${z && z.type === t ? form : ''}</div>`;
    const prev = this.prev();
    return `${Object.keys(LAYERS).filter(t => LAYERS[t].edit).map(layerCard).join('')}
${this.roomCard()}
${this.wallCard()}
${this.ovCard()}
${fold(S, 'origin', 'Nulpunt', `<div class="sub">Maten tellen vanaf het kruisje op de kaart: X naar ${o.dx > 0 ? 'rechts' : 'links'}, Y naar ${o.dy > 0 ? 'boven' : 'beneden'}.</div>
<div class="btns"><button class="on" data-a="pick">${S.pick ? 'Kiezen annuleren' : 'Nulpunt kiezen op kaart'}</button><button class="on" data-a="flipx">X omkeren</button><button class="on" data-a="flipy">Y omkeren</button></div>`)}
<div class="card"><span class="lbl">Naar de robot</span>
${S.msg ? `<div class="msg ${S.msg.ok ? 'ok' : 'err'}">${S.msg.ok ? '✓' : '⚠'} ${esc(S.msg.t)}</div>` : ''}
<div class="sub">${pend ? pend + (pend === 1 ? ' wijziging staat' : ' wijzigingen staan') + ' klaar. De robot verandert pas bij opslaan.' : 'Geen wijzigingen. De kaart toont wat de robot nu heeft.'}</div>
<div class="btns"><button class="on wide" data-a="reload" ${busy ? 'disabled' : ''}>${pend ? 'Wijzigingen weggooien' : 'Opnieuw ophalen'}</button>
${prev ? `<button class="on wide" data-a="restore" ${busy || pend ? 'disabled' : ''}>${S.sure ? 'Zeker? Tik nogmaals' : 'Stand van ' + new Date(prev.t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + ' terugzetten'}</button>` : ''}</div>
<button class="main" data-a="save" ${busy || !pend ? 'disabled' : ''}>${S.saving ? 'Opslaan…' : 'Opslaan naar robot'}</button></div>`;
  }
  chipsHtml() {
    const S = this.S, st = this._h?.states[this._c.entity], pend = this.S.zones ? this.pendN() : 0;
    const T = { docked: ['op laadstation', '--bat'], cleaning: ['maakt schoon', '--grid'], returning: ['rijdt terug', '--grid'], paused: ['gepauzeerd', '--own'], idle: ['staat stil', '--mut'], error: ['storing', '--bad'] }[st?.state] || [st ? st.state : 'onbekend', '--mut'];
    return (S.mapId ? `<span class="chip">${esc(this.mapName())}</span>` : '') + `<span class="chip"><i class="dot" style="background:var(${T[1]})"></i>${esc(T[0])}</span>` +
      (pend ? `<span class="chip"><i class="dot" style="background:var(--own)"></i>${pend} niet opgeslagen</span>` : '');
  }
  chips() { const c = this.shadowRoot?.getElementById('chips'); if (c) c.innerHTML = this.chipsHtml(); }
  paint(skipSide) {
    const R = this.shadowRoot; if (!R) return;
    const d = R.getElementById('dyn'); if (d) d.innerHTML = this.dyn();
    const ov = R.getElementById('ovl'); if (ov) ov.innerHTML = this.ovSvg();
    if (!skipSide) { const s = R.getElementById('side'); if (s) { s.innerHTML = this.side(); this.bindSide(); } }
    this.chips();    // concept bijwerken, niet bij elke muisbeweging
    clearTimeout(this._dt); this._dt = setTimeout(() => this.draftSave(), 250);
  }

  // ---- bediening --------------------------------------------------------
  pt(ev) { const svg = this.shadowRoot.querySelector('svg.map'), m = svg.getScreenCTM().inverse(); const x = ev.clientX * m.a + ev.clientY * m.c + m.e, y = ev.clientX * m.b + ev.clientY * m.d + m.f; return [x * MM, -y * MM]; }
  bind() {
    const R = this.shadowRoot, svg = R.querySelector('svg.map');
    R.querySelectorAll('.wrap > .card [data-a]').forEach(b => { b.onclick = () => this.act(b.dataset.a); });
    if (!svg) return;
    const ctm = svg.getScreenCTM(), upp = ctm && ctm.a ? 1 / ctm.a : 0.3;
    // maten van grepen en tekst hangen af van de schaal op het scherm: één keer opnieuw tekenen als die anders is
    if (!this._upp || Math.abs(upp - this._upp) > 0.002) { this._upp = upp; this._draw(); return; }
    svg.onpointerdown = ev => this.down(ev);
    svg.onpointermove = ev => this.move(ev);
    svg.onpointerup = svg.onpointercancel = ev => this.up(ev);
    svg.onpointerleave = () => { if (!this._drag) this.read(); };
    this.bindSide();
  }
  bindSide() {
    const R = this.shadowRoot;
    R.querySelectorAll('#side [data-a]').forEach(b => { b.onclick = () => this.act(b.dataset.a); });
    R.querySelectorAll('#side [data-sel]').forEach(b => { b.onclick = () => { this.S.sel = b.dataset.sel; this.paint(); }; });
    R.querySelectorAll('#side details[data-d]').forEach(d => { d.ontoggle = () => { const S = this.S; if (!!S.open[d.dataset.d] === d.open) return; S.open[d.dataset.d] = d.open; try { localStorage.setItem('robotkaart-open', JSON.stringify(S.open)); } catch (e) { /* geen opslag */ } }; });
    R.querySelectorAll('#side [data-rsel]').forEach(b => { b.onclick = () => { const S = this.S; S.rsel = S.rsel === b.dataset.rsel ? null : b.dataset.rsel; S.rsplit = null; S.rsure = null; S.sel = null; this._draw(); }; });
    const pos = R.querySelector('#side input[data-rf=pos]');
    if (pos) { const go = () => { const S = this.S, sp = S.rsplit, o = S.origin, v = parseNl(pos.value), err = R.getElementById('perr'); if (!sp?.pt) return;
        let m = v == null ? 'Vul een getal in, bijvoorbeeld 120,5.' : null;
        if (!m) { const mm = Math.round(sp.axis === 'y' ? o.y + o.dy * v * 10 : o.x + o.dx * v * 10); if (!this.cutAt(sp.axis === 'y' ? sp.pt[0] : mm, sp.axis === 'y' ? mm : sp.pt[1])) m = 'Op die plek ligt de lijn buiten de kamer.'; }
        pos.classList.toggle('bad', !!m); if (err) { err.hidden = !m; err.textContent = m ? '⚠ ' + m : ''; } if (!m) this.paint(); };
      pos.onchange = go; pos.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); pos.onchange = null; go(); } }; pos.onfocus = () => pos.select(); }
    const op = R.querySelector('#side input[data-of=op]'); if (op) op.oninput = () => { const o = this.S.ov; if (!o) return; o.op = +op.value / 100; this.ovStore(); const g = R.getElementById('ovl'); if (g) g.innerHTML = this.ovSvg(); };
    const file = R.getElementById('ovfile'); if (file) file.onchange = () => this.ovPick(file.files[0]);
    R.querySelectorAll('#side input[data-wf]').forEach(inp => {
      const go = () => { const S = this.S, w = this.wallSel(), v = parseNl(inp.value), err = R.getElementById('werr'); if (!w) return;
        let m = v == null ? 'Vul een getal in, bijvoorbeeld 120,5.' : null;
        if (!m) { const to = this.wallMm(w, v), [lo, hi] = wallRange(S.outl, w);
          if (to < lo || to > hi) { const lim = to < lo ? lo : hi, q = { ...w, at: lim }; m = 'Verder dan ' + nl(this.wallPos(q)) + ' cm kan niet: daar ligt de volgende muur.'; }
          else { S.outl = moveWall(S.outl, w, to); S.wsel = this.wallAfter(w, to); } }
        inp.classList.toggle('bad', !!m); if (err) { err.hidden = !m; err.textContent = m ? '⚠ ' + m : ''; }
        if (m) return; S.msg = null; this.paint(); };
      inp.onchange = go; inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.onchange = null; go(); } };
      inp.onfocus = () => inp.select();
    });
    R.querySelectorAll('#side input[data-f]').forEach(inp => {
      const go = () => { const z = this.S.zones.find(q => q.key === this.S.sel), v = parseNl(inp.value), err = R.getElementById('ferr'); if (!z) return;
        const m = v == null ? 'Vul een getal in, bijvoorbeeld 120,5.' : this.setField(z, inp.dataset.f, v);
        inp.classList.toggle('bad', !!m); if (err) { err.hidden = !m; err.textContent = m ? '⚠ ' + m : ''; }
        if (m) return; this.S.msg = null; this.paint(true); this.syncForm(inp); this.syncList(); };
      inp.onchange = go; inp.onkeydown = ev => { if (ev.key === 'Enter') { go(); inp.select(); } };
      inp.onfocus = () => inp.select();
    });
  }
  syncForm(skip) {
    const z = this.S.zones.find(q => q.key === this.S.sel); if (!z || z.del) return; const f = this.fields(z);
    this.shadowRoot.querySelectorAll('#side input[data-f]').forEach(i => { if (i !== skip || this.shadowRoot.activeElement !== i) { i.value = nl(f[i.dataset.f]); i.classList.remove('bad'); } else i.value = nl(f[i.dataset.f]); });
  }
  syncList() {
    this.shadowRoot.querySelectorAll('#side [data-sel]').forEach(b => { const q = this.S.zones.find(z => z.key === b.dataset.sel); if (!q) return;
      b.querySelector('.st').textContent = this.status(q); });
    const s = this.shadowRoot.querySelector('#side button.main'), p = this.pendN(); if (s) s.disabled = !p || this.S.loading || this.S.saving;
    this.chips();
  }
  read(ev) {
    const el = this.shadowRoot.getElementById('read'); if (!el) return;
    if (!ev || this.S.pick) { el.textContent = this.S.pick ? 'Tik op een hoek van een muur, of op een andere plek op de kaart.' : this.hint(); return; }
    const [x, y] = this.pt(ev), [ux, uy] = this.u(x, y); el.textContent = 'Aanwijzer: X ' + nl(ux, 0) + ' · Y ' + nl(uy, 0) + ' cm';
  }
  down(ev) {
    const S = this.S, t = ev.target, [x, y] = this.pt(ev);
    if (S.pick) {
      const c = t.closest?.('[data-corner]'), p = c ? c.dataset.corner.split(',').map(Number) : [snap(x), snap(y)];
      const cx = (S.vb.x + S.vb.w / 2) * MM, cy = -(S.vb.y + S.vb.h / 2) * MM;
      S.origin = { x: p[0], y: p[1], dx: cx >= p[0] ? 1 : -1, dy: cy >= p[1] ? 1 : -1 }; S.pick = false; this.savePrefs(); this._draw(); return;
    }
    if (S.cal) {
      const o = S.ov, n = S.cal.pts.length, sx = x / MM, sy = -y / MM, m = this.ovM();
      if (n === 0) { const [px, py] = applySim(invertSim(m), sx, sy); if (px < 0 || py < 0 || px > o.w || py > o.h) return; S.cal.pts.push([px, py]); this._draw(); return; }
      if (n === 1) {
        // het aangetikte punt van de tekening naar deze plek op de kaart schuiven; draaiing en grootte blijven
        const c = t.closest?.('[data-corner]'), q = c ? c.dataset.corner.split(',').map(Number) : null, a = q ? [q[0] / MM, -q[1] / MM] : [sx, sy], at = applySim(m, ...S.cal.pts[0]);
        o.m = { a: m.a, b: m.b, tx: m.tx + a[0] - at[0], ty: m.ty + a[1] - at[1] }; o.show = true; S.cal.pts.push(a); this.ovStore(); this._draw(); return;
      }
      // schalen rond het eerste punt, verhouding blijft gelijk
      const a = S.cal.pts[1], v0 = [sx - a[0], sy - a[1]]; if (Math.hypot(...v0) < 12 * (this._upp || 0.3)) return;
      ev.preventDefault(); this._drag = { cal: true, a, v0, m0: { ...o.m }, moved: false };
      this.shadowRoot.querySelector('svg.map').setPointerCapture(ev.pointerId); return;
    }
    if (S.rsplit && !S.wmode) { if (this.cutAt(snap(x), snap(y))) this.paint(); else { S.msg = { ok: false, t: 'Tik binnen de gekozen kamer.' }; this.paint(); } return; }
    if (S.wmode) {
      const wl = t.closest?.('[data-wall]'), w = wl && S.outl ? wallsOf(S.outl).find(q => q.id === wl.dataset.wall) : null;
      if (!w) { if (S.wsel) { S.wsel = null; this.paint(); } return; }
      if (S.wsel !== w.id) { S.wsel = w.id; this.paint(); }
      if (S.loading || S.saving) return;
      ev.preventDefault();
      this._drag = { wall: w, rooms0: S.outl, p0: w.axis === 'x' ? x : y, x0: x, y0: y, moved: false };
      this.shadowRoot.querySelector('svg.map').setPointerCapture(ev.pointerId); return;
    }
    const h = t.closest?.('[data-h]'), g = t.closest?.('[data-zone]');
    if (!h && !g) { if (S.sel) { S.sel = null; this.paint(); } return; }
    const key = h ? S.sel : g.dataset.zone, z = S.zones.find(q => q.key === key); if (!z) return;
    if (S.sel !== key) { S.sel = key; this.paint(); }
    if (z.del || S.loading || S.saving) return;
    ev.preventDefault();
    this._drag = { z, h: h ? h.dataset.h : null, x0: x, y0: y, s0: JSON.parse(JSON.stringify(z.s)), moved: false };
    this.shadowRoot.querySelector('svg.map').setPointerCapture(ev.pointerId);
  }
  move(ev) {
    const D = this._drag; if (!D) { if (ev.pointerType === 'mouse') this.read(ev); return; }
    if (D.cal) { const [px, py] = this.pt(ev), v = [px / MM - D.a[0], -py / MM - D.a[1]], k = Math.min(20, Math.max(0.05, Math.hypot(...v) / Math.hypot(...D.v0))), o = this.S.ov;
      o.m = { a: D.m0.a * k, b: D.m0.b * k, tx: D.a[0] + k * (D.m0.tx - D.a[0]), ty: D.a[1] + k * (D.m0.ty - D.a[1]) }; D.moved = true;
      const g = this.shadowRoot.getElementById('ovl'); if (g) g.innerHTML = this.ovSvg(); return; }
    const [x, y] = this.pt(ev), dx = snap(x - D.x0), dy = snap(y - D.y0), s0 = D.s0;
    if (!D.moved && Math.hypot(x - D.x0, y - D.y0) < 3 * (this._upp || 0.3) * MM) return;
    D.moved = true;
    if (D.wall) {
      // muur: alleen haaks op zichzelf, vastklikken op andere muren of het raster vanaf het nulpunt
      const w = D.wall, S = this.S, [lo, hi] = wallRange(D.rooms0, w);
      const to = Math.min(hi, Math.max(lo, snapWall(D.rooms0, w, w.at + ((w.axis === 'x' ? x : y) - D.p0), w.axis === 'x' ? S.origin.x : S.origin.y)));
      S.outl = moveWall(D.rooms0, w, to); S.wsel = this.wallAfter(w, Math.round(to));
      this.paint(true); const inp = this.shadowRoot.querySelector('#side input[data-wf]'), q = this.wallSel(); if (inp && q) { inp.value = nl(this.wallPos(q)); inp.classList.remove('bad'); }
      this.syncList(); return;
    }
    if (!D.h) D.z.s = moveShape(s0, dx, dy);
    else if (D.h === 'a' || D.h === 'b') {
      // een eindpunt van een lijn: het andere blijft liggen
      const a = D.h === 'a', px = snap((a ? s0.x1 : s0.x2) + (x - D.x0)), py = snap((a ? s0.y1 : s0.y2) + (y - D.y0)), ox = a ? s0.x2 : s0.x1, oy = a ? s0.y2 : s0.y1;
      if (Math.hypot(px - ox, py - oy) >= MIN) D.z.s = a ? { ...s0, x1: px, y1: py } : { ...s0, x2: px, y2: py };
    }
    else if (D.h === 'r') D.z.s = { ...s0, r: Math.max(MIN / 2, snap(Math.hypot(x - s0.cx, y - s0.cy))) };
    else {
      let { x1, x2, y1, y2 } = s0;
      if (D.h.includes('w')) x1 = Math.min(snap(s0.x1 + (x - D.x0)), x2 - MIN); else x2 = Math.max(snap(s0.x2 + (x - D.x0)), x1 + MIN);
      if (D.h.includes('s')) y1 = Math.min(snap(s0.y1 + (y - D.y0)), y2 - MIN); else y2 = Math.max(snap(s0.y2 + (y - D.y0)), y1 + MIN);
      D.z.s = { shape: 'rect', x1, x2, y1, y2 };
    }
    this.paint(true); this.syncForm(); this.syncList();
  }
  up(ev) { if (!this._drag) return; if (this._drag.cal && this._drag.moved) this.ovStore(); const m = this._drag.moved; this._drag = null; try { this.shadowRoot.querySelector('svg.map').releasePointerCapture(ev.pointerId); } catch (e) { /* al losgelaten */ } if (m) { this.S.msg = null; this.paint(); } }
  act(a) {
    const S = this.S, z = S.zones.find(q => q.key === S.sel);
    if (a !== 'restore') S.sure = false;
    if (a === 'reload') { S.sel = null; S.pick = false; this.draftDrop(); this.load(); return; }
    if (a === 'wmode') { S.wmode = !S.wmode; S.sel = null; S.wsel = null; S.pick = false; S.rsplit = null; S.cal = null; this._draw(); return; }
    const sure = (k, fn) => { if (S.rsure !== k) { S.rsure = k; this.paint(); clearTimeout(this._rsT); this._rsT = setTimeout(() => { if (S.rsure === k) { S.rsure = null; this.paint(); } }, 5000); return; } S.rsure = null; return fn(); };
    const room = this.roomSel();
    if (a === 'rname' && room) { const R = this.shadowRoot, nm = R.querySelector('#side input[data-rf=name]').value.trim(), ty = +R.querySelector('#side select[data-rf=type]').value, err = R.getElementById('rerr');
      if (!nm) { err.hidden = false; err.textContent = '⚠ Vul een naam in.'; return; }
      return this.roomOp([{ act: 'rename', mssid: room.id, type: 'ar', name: nm, subtype: String(ty) }], [], 'Naam opgeslagen.'); }
    if (a.startsWith('rsplit:') && room) { const ax = a.slice(7); S.rsplit = ax && S.rsplit?.axis !== ax ? { axis: ax } : null; S.rsure = null; S.wmode = false; S.pick = false; S.cal = null; S.sel = null; S.msg = null; this._draw(); return; }
    if (a === 'rdo' && room && S.rsplit?.line) return sure('split', () => { const [p, q] = S.rsplit.line; return this.roomOp([{ type: 'ar', act: 'divide', mssid: room.id, value: `${p[0]},${p[1]};${q[0]},${q[1]}` }], [room.id], room.name + ' is gesplitst. Geef het nieuwe deel een naam.'); });
    if (a.startsWith('rmerge:') && room) { const id = a.slice(7), other = S.rooms.find(q => q.id === id); if (!other) return;
      return sure('merge' + id, () => this.roomOp([{ act: 'merge', mssid: room.id, type: 'ar' }, { act: 'merge', mssid: id, type: 'ar' }], [room.id, id], room.name + ' en ' + other.name + ' zijn samengevoegd.')); }
    if (a === 'ovpick') { this.shadowRoot.getElementById('ovfile')?.click(); return; }
    if (S.ov) {
      if (a === 'ovshow') { S.ov.show = !S.ov.show; this.ovStore(); this.paint(); return; }
      if (a === 'ovcal') { S.cal = S.cal ? null : { pts: [] }; S.wmode = false; S.pick = false; S.rsplit = null; S.sel = null; S.msg = null; this._draw(); return; }
      if (a === 'ovrot') { const o = S.ov, m = this.ovM(), fix = S.cal?.pts.length === 2, c = fix ? S.cal.pts[1] : applySim(m, o.w / 2, o.h / 2), q = fix ? S.cal.pts[0] : [o.w / 2, o.h / 2], n = { a: -m.b, b: m.a }; n.tx = c[0] - (n.a * q[0] - n.b * q[1]); n.ty = c[1] - (n.b * q[0] + n.a * q[1]); o.m = n; this.ovStore(); this.paint(); return; }
      if (a === 'ovdel') return sure('ovdel', async () => { try { await idbDo('readwrite', st => st.delete(this.ovKey())); localStorage.removeItem('robotkaart-overlay-' + this.ovKey()); } catch (e) { /* al weg */ } URL.revokeObjectURL(S.ov.url); S.ov = null; S.cal = null; this._draw(); });
    }
    if (a === 'wsave' && S.outl0) { S.wsaved = { t: Date.now(), rooms: cloneRooms(S.outl0) }; this.savePrefs(); S.msg = { ok: true, t: 'Muren bewaard.' }; this.paint(); return; }
    if (a === 'wrestore' && this.wallsFit()) { S.outl = cloneRooms(S.wsaved.rooms); S.wsel = null; S.msg = null; this.paint(); return; }
    if (a === 'wauto') { S.wauto = !S.wauto; this.savePrefs(); this.paint(); return; }
    if (a === 'pick') { S.pick = !S.pick; if (S.pick) { S.wmode = false; S.wsel = null; S.rsplit = null; S.cal = null; } this._draw(); return; }
    if (a === 'flipx' || a === 'flipy') { S.origin = { ...S.origin, [a === 'flipx' ? 'dx' : 'dy']: -S.origin[a === 'flipx' ? 'dx' : 'dy'] }; this.savePrefs(); this._draw(); return; }
    if (a.startsWith('add:')) {
      // midden in beeld; een zone een halve meter, een tapijt een meter groot
      const [, type, sh] = a.split(':'), h = type === 'ct' ? 500 : 250;
      const cx = snap((S.vb.x + S.vb.w / 2) * MM), cy = snap(-(S.vb.y + S.vb.h / 2) * MM), n = ++S.n;
      // een nieuw tapijt begint op 'alleen vacuüm', net als in de app
      S.zones.push({ key: 'n' + n, n, id: null, type, orig: [], parts: [], del: false, sub: type === 'ct' ? '1' : null, sub0: null, s: sh === 'rect' ? { shape: 'rect', x1: cx - h, x2: cx + h, y1: cy - h, y2: cy + h } : sh === 'line' ? { shape: 'line', x1: cx - 500, y1: cy, x2: cx + 500, y2: cy } : { shape: 'circle', cx, cy, r: h } });
      S.sel = 'n' + n; S.msg = null; this.paint(); return;
    }
    if (a.startsWith('sub:') && z && z.type === 'ct') { z.sub = a.slice(4); S.msg = null; this.paint(); return; }
    if (a === 'del' && z) { if (z.id == null) { S.zones = S.zones.filter(q => q !== z); S.sel = null; } else z.del = true; S.msg = null; this.paint(); return; }
    if (a === 'undel' && z) { z.del = false; this.paint(); return; }
    if (a === 'save') return this.save();
    if (a === 'restore') { if (!S.sure) { S.sure = true; this.paint(); clearTimeout(this._sureT); this._sureT = setTimeout(() => { S.sure = false; this.paint(); }, 5000); return; } S.sure = false; return this.restore(); }
  }
  // Concept: wat nog niet is opgeslagen blijft in deze browser bewaard, zodat het er nog is
  // als de pagina tussendoor verdwijnt (tabblad gesloten, Home Assistant opnieuw verbonden).
  draftKey() { return 'robotkaart-concept-' + this._c.entity + '-' + this.S.mapId; }
  draftSave() {
    const S = this.S; if (S.loading || S.saving || S.err || !S.mapId) return;
    try {
      if (!this.pendN()) { localStorage.removeItem(this.draftKey()); return; }
      localStorage.setItem(this.draftKey(), JSON.stringify({ t: Date.now(), zones: this.pending().map(z => ({ id: z.id, type: z.type, s: z.s, sub: z.sub, del: z.del, orig: z.orig })), outl: this.wallsChanged() ? S.outl : null }));
    } catch (e) { /* opslag vol of uitgeschakeld: dan geen concept */ }
  }
  draftDrop() { try { localStorage.removeItem(this.draftKey()); } catch (e) { /* idem */ } }
  draftApply() {
    const S = this.S; let d; try { d = JSON.parse(localStorage.getItem(this.draftKey())); } catch (e) { d = null; }
    if (!d || !Array.isArray(d.zones)) { this.draftDrop(); return; }
    let done = 0, lost = 0;
    for (const e of d.zones) {
      // alleen wat nog past bij wat de robot nu heeft; de rest vervalt
      if (!e || !LAYERS[e.type]?.edit || !e.s || !['rect', 'circle', 'line', 'poly'].includes(e.s.shape) || !Array.isArray(e.orig)) { lost++; continue; }
      if (e.id == null) { const n = ++S.n; S.zones.push({ key: 'n' + n, n, id: null, type: e.type, orig: [], parts: [], del: false, sub: e.type === 'ct' ? String(e.sub ?? '1') : null, sub0: null, s: e.s }); done++; continue; }
      const z = S.zones.find(q => q.type === e.type && q.id === e.id);
      if (!z || !samePts(z.orig, e.orig)) { lost++; continue; }
      z.s = e.s; z.del = !!e.del; if (z.type === 'ct' && e.sub != null) z.sub = String(e.sub); done++;
    }
    if (d.outl) { if (S.outl0 && sameShape(d.outl, S.outl0)) { S.outl = cloneRooms(d.outl); done++; } else lost++; }
    if (!done && !lost) { this.draftDrop(); return; }
    const when = new Date(d.t || Date.now()).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    S.msg = { ok: done > 0, t: (done ? 'Je niet-opgeslagen wijzigingen van ' + when + ' zijn teruggehaald. Sla ze op of gooi ze weg.' : 'Je niet-opgeslagen wijzigingen van ' + when + ' zijn vervallen: de robot heeft intussen iets anders.') + (done && lost ? ' ' + (lost === 1 ? '1 wijziging is vervallen' : lost + ' wijzigingen zijn vervallen') + ' omdat de robot daar intussen iets anders heeft.' : '') };
    if (!done) this.draftDrop();
  }
  prevKey() { return 'robotkaart-vorige-' + this._c.entity + '-' + this.S.mapId; }
  prev() { try { const p = JSON.parse(localStorage.getItem(this.prevKey())); return p && Array.isArray(p.zones) ? p : null; } catch (e) { return null; } }
  async save() {
    const S = this.S, todo = this.pending(), wch = this.wallsChanged(), total = todo.length + (wch ? 1 : 0); if (!total || S.saving) return;
    // bewaar wat de robot nu heeft, zodat één stap terug kan
    try { localStorage.setItem(this.prevKey(), JSON.stringify({ t: Date.now(), types: Object.keys(LAYERS).filter(t => LAYERS[t].edit), zones: S.zones.filter(z => z.id != null && LAYERS[z.type].edit).flatMap(z => z.parts.map(q => ({ type: z.type, points: q.pts, sub: z.sub0 }))) })); } catch (e) { /* geen opslag */ }
    S.saving = true; S.msg = null; this.paint();
    let done = 0;
    try {
      const now = await this.call('get_map_zones', { types: ['vw'] });
      if (String(now.map_id) !== String(S.mapId)) throw new Error('de robot gebruikt intussen een andere kaart. Er is niets opgeslagen.');
      // eerst verwijderen, dan wijzigen, dan toevoegen: zo verschuiven er geen nummers onderweg
      // per zone één of meer opdrachten: een ronde no-go-zone is drie rechthoeken op de robot
      const ops = [], left = new Map(), op = (z, kind, data) => { ops.push({ z, kind, data }); left.set(z, (left.get(z) || 0) + 1); };
      for (const z of todo) {
        const sub = z.type === 'ct' ? { subtype: z.sub } : {};
        if (z.del) { for (const q of z.parts) op(z, 'del', { zone_id: q.id }); continue; }
        if (!this.isRound(z)) { op(z, z.id != null ? 'mod' : 'add', { ...(z.id != null ? { zone_id: z.id } : {}), points: pointsFromShape(z.s, z.type), ...sub }); continue; }
        const rects = circleRects(z.s);
        if (z.parts.length === 3) rects.forEach((pts, i) => op(z, 'mod', { zone_id: z.parts[i].id, points: pts }));
        else { for (const q of z.parts) op(z, 'del', { zone_id: q.id }); rects.forEach(pts => op(z, 'add', { points: pts })); }
      }
      for (const kind of ['del', 'mod', 'add']) for (const o of ops.filter(q => q.kind === kind)) {
        await this.call(kind === 'del' ? 'delete_map_zone' : 'set_map_zone', { zone_type: o.z.type, map_id: S.mapId, ...o.data });
        left.set(o.z, left.get(o.z) - 1); if (!left.get(o.z)) done++;
      }
      let extra = '';
      if (wch) { await this.call('set_map_outlines', { map_id: S.mapId, rooms: S.outl }); done++;
        // wie muren automatisch laat terugzetten, wil na een eigen wijziging de nieuwe stand bewaren
        if (S.wsaved && S.wauto) { S.wsaved = { t: Date.now(), rooms: cloneRooms(S.outl) }; this.savePrefs(); } }
      else if (todo.length) extra = await this.autoWalls();
      S.msg = { ok: true, t: (done === 1 ? '1 wijziging opgeslagen op de robot.' : done + ' wijzigingen opgeslagen op de robot.') + extra };
    } catch (e) { S.msg = { ok: false, t: 'Opslaan is na ' + done + ' van ' + total + ' gestopt: ' + (e.message || e.code || e) + ' Hieronder staat wat de robot nu heeft.' }; }
    S.saving = false; S.sel = null; this.draftDrop(); await this.load(true);
  }
  // na een wijziging van zones zet de robot de muren terug naar zijn eigen meting; zet dan de bewaarde terug
  async autoWalls() {
    const S = this.S; if (!S.wauto || !S.wsaved) return '';
    const now = await this.call('get_map_outlines');
    if (String(now.map_id) !== String(S.mapId)) return '';
    if (!sameShape(now.rooms, S.wsaved.rooms)) return ' De bewaarde muren zijn niet teruggezet: de kamers zijn veranderd. Bewaar de muren opnieuw.';
    if (sameRooms(now.rooms, S.wsaved.rooms)) return '';
    await this.call('set_map_outlines', { map_id: S.mapId, rooms: S.wsaved.rooms });
    return ' De bewaarde muren zijn teruggezet.';
  }
  async restore() {
    const S = this.S, p = this.prev(); if (!p) return;
    S.saving = true; S.msg = null; this.paint();
    try {
      const now = await this.call('get_map_zones', { types: ['vw'] });
      if (String(now.map_id) !== String(S.mapId)) throw new Error('de robot gebruikt intussen een andere kaart.');
      // Alleen de lagen die in de bewaarde stand zitten (een oudere stand kent geen tapijten),
      // en wat al gelijk is blijft staan: zo houdt het zijn nummer.
      const types = p.types || ['vw'], want = p.zones.filter(z => types.includes(z.type));
      const same = (q, z) => q.type === z.type && samePts(q.pts, z.points) && (q.type !== 'ct' || q.sub === (z.sub || '1'));
      const have = S.zones.filter(q => q.id != null && types.includes(q.type)).flatMap(q => q.parts.map(part => ({ type: q.type, id: part.id, pts: part.pts, sub: q.sub0 }))), keep = new Set();
      const todo = want.filter(z => { const q = have.find(h => !keep.has(h) && same(h, z)); if (q) keep.add(q); return !q; });
      for (const q of have) if (!keep.has(q)) await this.call('delete_map_zone', { zone_id: q.id, zone_type: q.type, map_id: S.mapId });
      for (const z of todo) await this.call('set_map_zone', { zone_type: z.type, map_id: S.mapId, points: z.points, ...(z.type === 'ct' ? { subtype: z.sub || '1' } : {}) });
      localStorage.removeItem(this.prevKey());
      S.msg = { ok: true, t: 'Vorige stand teruggezet.' + await this.autoWalls() };
    } catch (e) { S.msg = { ok: false, t: 'Terugzetten is mislukt: ' + (e.message || e.code || e) + ' Hieronder staat wat de robot nu heeft.' }; }
    S.saving = false; S.sel = null; this.draftDrop(); await this.load(true);
  }
}
if (!customElements.get('robot-kaart-card')) customElements.define('robot-kaart-card', RobotKaartCard);
window.customCards = window.customCards || [];
if (!window.customCards.some(c => c.type === 'robot-kaart-card')) window.customCards.push({ type: 'robot-kaart-card', name: 'Robotkaart', description: 'No-go-zones, tapijten, kamers en muren van de Ecovacs-robot op maat bewerken' });
