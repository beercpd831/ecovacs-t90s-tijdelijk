# Robotkaart: muren verplaatsen, bewaren en terugzetten

Akkoord van Peter op 2026-12-04. De overlay van de bouwtekening volgt als apart onderdeel.

## Waarom
In de Ecovacs-app kun je muren alleen op het oog verslepen, en na elke wijziging van zones of
kamers springen ze terug naar wat de robot er zelf van maakte. Peter wil muren op maat zetten
en een bewaarde stand in één keer terug kunnen laden.

## Doelen
- Een muur (rand van een kameromtrek) haaks verslepen of op maat intypen.
- Snap op 5 cm en op de lijn van andere muren.
- Muren bewaren en terugzetten, opgeslagen in Home Assistant (werkt op elk apparaat).
- Keuze "na elke opslag automatisch terugzetten".

## Niet
- Hoeken of muren toevoegen of weghalen (doet de app ook niet).
- Kamers splitsen, samenvoegen of hernoemen (later).
- Zones en tapijten in de bewaarde stand (die hebben al "vorige stand").

## Wat zou het bederven
- Een omtrek sturen die niet bij de kamers van de robot past. Daarom: terugzetten weigert als
  het aantal kamers of het aantal hoeken per kamer niet gelijk is aan wat de robot nu heeft.
- Schrijven naar een andere kaart dan de bewerkte (zelfde controle op kaart-id als bij zones).

## Protocol (afgekeken)
- Lezen: `getMapInfo_V2 {mid, type: "1"}` -> `info` = base64 + zstd van
  `[["1", "<k>;x,y,<soort>;x,y,<soort>;...", ...]]`, één tekst per kamer, mm.
- `<soort>` hoort bij de rand die in dat hoekpunt eindigt: `1` buitenmuur, `2` binnenmuur
  tussen twee kamers, `3-1-0` open grens (deur of splitslijn).
- Schrijven: `setMapInfo_V2 {mid, type: "1", info: ["1", "<kamer 0>", "<kamer 1>", ...]}`,
  altijd alle kamers.

## Aanpak
Gekozen: de kaart rekent de nieuwe omtrekken uit, de integratie krijgt twee dunne acties
(`get_map_outlines`, `set_map_outlines`) die alleen ont- en verpakken en het formaat
controleren. Alternatieven: alles via `raw_command` vanuit de kaart (geen controle aan de
serverkant, zstd in de browser nodig) of de verplaatslogica in Python (trage sleepbeweging,
dubbele logica). Bewaarde stand in de gebruikersdata van de HA-frontend onder dezelfde sleutel
als het nulpunt, per kaart-id.

## Gedrag van verplaatsen
- Een muur is een recht stuk, horizontaal of verticaal, over kamers heen samengevoegd als randen op dezelfde lijn elkaar raken.
- Verslepen verschuift alle hoekpunten, in alle kamers, die op dezelfde lijn liggen én binnen
  het bereik van die rand vallen, zodat een gedeelde muur in beide kamers meegaat en
  aangrenzende randen langer of korter worden.
- Een muur mag niet op of voorbij het naastliggende hoekpunt komen (minimaal 1 cm ertussen).
- Schuine randen zijn niet te verplaatsen.

## Aan de bouwer
Vormgeving volgens `STIJL.md`/`design.md`; namen van knoppen; testopzet zoals de bestaande
`itest.py` en `tests/test_map_editor.py`.
