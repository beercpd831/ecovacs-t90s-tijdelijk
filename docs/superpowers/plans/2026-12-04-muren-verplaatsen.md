# Muren verplaatsen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** In de Robotkaart muren op maat verplaatsen, bewaren en terugzetten.

**Architecture:** De integratie krijgt twee dunne acties die de kameromtrekken ont- en verpakken en het formaat controleren. De kaart (`robotkaart.js`) rekent verplaatsingen uit met zuivere, geëxporteerde functies en bewaart de stand in de HA-gebruikersdata.

**Tech Stack:** Python (HA custom integration, deebot-client 18.7.0), één ES-module zonder build, pytest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-muren-verplaatsen-design.md`

## Global Constraints
- Schrijven altijd alle kamers, `type: "1"`, `info: ["1", ...]`.
- Soort per hoekpunt blijft ongewijzigd; alleen x of y verandert.
- Snap 50 mm op het raster, plus snap op lijnen van andere muren binnen 80 mm.
- Minimale afstand tot het naastliggende hoekpunt op dezelfde rand: 10 mm (bijgesteld: een sprong in een muur moet bijna recht te trekken zijn).
- Vormgeving volgens `STIJL.md`: 44 px tikdoelen, één accent voor de hoofdactie.

## Review Focus
- Bewaarde stand past niet meer bij de kamers (na splitsen/samenvoegen) -> terugzetten weigert met tekst, er wordt niets gestuurd. Test in taak 3.
- Robot wisselt van kaart tussen laden en opslaan -> niets sturen. Test in taak 3.
- Gedeelde muur: beide kamers bewegen mee, ook als de buurkamer extra hoekpunten op die lijn heeft. Test in taak 2.
- Robot geeft een omtrek met schuine rand -> die rand is niet te verslepen, de rest wel. Test in taak 2.
- Robot weigert de omtrek (foutcode) -> melding met tekst, stand opnieuw ophalen. Test in taak 3.

---

### Task 1: Acties get/set_map_outlines
**Files:** Modify `custom_components/ecovacs/_map_editor.py`, `vacuum.py`, `services.py`, `services.yaml`, `strings.json`, `translations/en.json`; Test `tests/test_map_editor.py`.

**Interfaces (Produces):**
- `parse_outlines(info_b64: str) -> list[dict]` -> `[{"key": "0", "points": [[x, y, "soort"], ...]}, ...]`
- `build_outline_params(map_id: str, rooms: list[dict]) -> dict` -> `{"mid", "type": "1", "info": ["1", "0;x,y,s;...", ...]}`; weigert lege lijst, kamers met < 3 punten, soorten buiten `{"1","2","3-1-0"}` (regex `^\d+(-\d+)*$`), niet-gehele coördinaten.
- Acties `ecovacs.get_map_outlines()` -> `{map_id, rooms}` en `ecovacs.set_map_outlines(rooms, map_id?)` -> antwoord van de robot (fout bij code != 0, zoals `set_map_zone`).

- [ ] Test: de vanochtend opgevangen `info` (4 kamers) ontleedt naar 4 kamers; `build_outline_params` van kamers 0-2 van 10:48:36 geeft exact de tekst die de app stuurde; ongeldige invoer geeft `HomeAssistantError`.
- [ ] Implementeren, pytest groen, commit.

### Task 2: Verplaatslogica in de kaart
**Files:** Modify `www/robotkaart.js`; Test `kaart/utest.mjs` (node).

**Interfaces (Produces, geëxporteerd):**
- `edgesOf(rooms) -> [{room, i, j, axis: 'x'|'y', at, from, to, kind}]` (rand i->j; `axis: 'x'` = verticale rand op x=at; schuine randen niet in de lijst).
- `moveEdge(rooms, edge, to) -> rooms'` verschuift alle hoekpunten in alle kamers met dezelfde `at` op die as en binnen `[from, to]` van de rand; begrensd op 100 mm van de naburige evenwijdige randen.
- `snapEdge(rooms, edge, to) -> number` (lijnen van andere randen binnen 80 mm, anders 50 mm raster).
- `sameShape(a, b) -> boolean` (zelfde kamersleutels, zelfde aantal punten en soorten).

- [ ] Tests: gedeelde muur gang/keuken (x 2825) verschuift in beide kamers inclusief deurpunten; buitenmuur rekt buren op; begrenzing; snap op andere muur; schuine rand ontbreekt in `edgesOf`; `sameShape` vals na extra kamer.
- [ ] Implementeren, node-test groen, commit.

### Task 3: Bediening, bewaren en terugzetten
**Files:** Modify `www/robotkaart.js`, testpagina `kaart/index.html`, `kaart/itest.py`.

- Laag "Muren": randen als sleepbare lijnen boven de kaart (alleen zichtbaar/te pakken als "Muren verplaatsen" aan staat, zodat zones slepen niet hindert); geselecteerde rand toont één veld "Positie (cm vanaf nulpunt)".
- Wijzigingen tellen mee in "niet opgeslagen"; "Opslaan naar robot" stuurt eerst zones, dan omtrekken.
- Kaart "Muren": "Muren bewaren", "Bewaarde muren terugzetten" (twee keer tikken), schakelaar "Na elke opslag terugzetten". Opslag in `frontend/set_user_data` sleutel `robotkaart` -> `{<entity>: {maps: {<mid>: {..., walls: {t, rooms}, autoWalls: bool}}}}`.
- Terugzetten weigert bij `!sameShape` met tekst "De kamers zijn veranderd sinds je de muren bewaarde. Bewaar ze opnieuw."

- [ ] Playwright: rand slepen (snap), positie typen, opslaan -> `set_map_outlines` met juiste kamers; bewaren, robot "springt terug" in mock, terugzetten herstelt; automatisch terugzetten na zone-opslag; weigeren na extra kamer; andere kaart-id; foutcode; telefoonbreedte 44 px en geen overflow.
- [ ] Schermfoto tegen `design.md` controleren, commit.

### Task 4: Uitrollen
- [ ] Manifest `2026.12.0+tijdelijk.7`, README, push, Marketplace bijwerken, HA herstart, resource `?v=7`, op de echte robot uitlezen met `get_map_outlines` (alleen lezen), vault bijwerken.
