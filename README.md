# Ecovacs: tijdelijke login2- en T90S-fix

Tijdelijke custom integratie voor Home Assistant met domein `ecovacs`. Zolang hij geïnstalleerd is, vervangt hij de ingebouwde Ecovacs-integratie.

> **Tijdelijk en onofficieel.** Gemaakt voor één installatie (HA 2026.12.0, DEEBOT T90S PRO OMNI, EU). Geen ondersteuning, geen garantie. Verwijder hem zodra Home Assistant de onderstaande problemen zelf oplost; anders blijft HA deze oude kopie gebruiken.

## Wat het oplost

| Probleem | Oorzaak | Bron van de oplossing |
| --- | --- | --- |
| Inloggen faalt met "Onverwachte fout" (`1013`, daarna `sendEmailVerifyCode` → `0003`) | [home-assistant/core#194725](https://github.com/home-assistant/core/issues/194725) | [DeebotUniverse/client.py PR #1920](https://github.com/DeebotUniverse/client.py/pull/1920): login via `v2/user/login2`, verificatie per e-mailcode |
| DEEBOT T90S PRO OMNI (EU-klasse `298z64`) wordt niet herkend | deebot-client 18.7.0 kent de klasse niet | [DeebotUniverse/client.py PR #2012](https://github.com/DeebotUniverse/client.py/pull/2012) |

Daarnaast zes extra acties voor het bewerken van de kaart:

| Actie | Doet |
| --- | --- |
| `ecovacs.get_map_zones` | Geeft de zones van de huidige kaart terug (no-go `vw`, no-mop `mw`, tapijt `ct`) met hoekpunten in millimeters, plus de positie van laadstation en robot |
| `ecovacs.set_map_zone` | Voegt een no-go-zone, no-mop-zone of tapijt toe, of wijzigt er een als `zone_id` is meegegeven. Bij een tapijt hoort `subtype`: 0 zoals op de vloer, 1 alleen vacuüm, 2 alleen passeren, 3 geen toegang |
| `ecovacs.delete_map_zone` | Verwijdert een no-go-zone, no-mop-zone of tapijt |
| `ecovacs.get_map_outlines` | Geeft de kameromtrekken ("muren") van de huidige kaart: per kamer een lijst `[x, y, soort]` in millimeters |
| `ecovacs.set_map_outlines` | Vervangt de omtrekken van alle kamers (zo verplaats je muren) |
| `ecovacs.raw_command` | Stuurt een willekeurig commando naar de robot en geeft het ruwe antwoord terug |

Het protocol (`getMapSet_V2` / `setMapSet_V2`) is afgekeken van de Ecovacs-app; zie `custom_components/ecovacs/_map_editor.py`.

## Dashboardkaart: no-go-zones en tapijten op maat

De integratie levert een dashboardkaart mee (`custom_components/ecovacs/www/robotkaart.js`), bereikbaar op `/ecovacs_tijdelijk/robotkaart.js`. Daarmee versleep je no-go-zones op de plattegrond of vul je positie en afmeting in centimeters in, gemeten vanaf een zelf gekozen nulpunt. Rechthoek, lijn en rond (rond wordt een veelhoek van 16 punten; de Ecovacs-app toont zo'n zone niet). Tapijten kunnen rechthoekig of rond zijn en krijgen een van de vier keuzes uit de app (geen toegang, alleen vacuüm, alleen passeren, zoals op de vloer). De robot houdt zich alleen aan rechthoekige no-go-zones (een veelhoek negeert hij bij het rijden); een ronde no-go-zone wordt daarom als drie rechthoeken met hetzelfde middelpunt opgeslagen, die tot 15,5% van de straal buiten de cirkel steken. Kamers kun je hernoemen, splitsen (lijn van rand tot rand) en samenvoegen; de muren van de kamers die niet meedoen worden daarna teruggezet. Een plattegrond of bouwtekening kun je half doorzichtig over de kaart leggen en met twee punten uitlijnen; die afbeelding blijft in de browser. Muren (de randen van de kamers) kun je haaks verslepen of op maat zetten; ze klikken vast op 5 cm en op de lijn van andere muren. Omdat de robot muren terugzet naar zijn eigen meting zodra je zones of kamers wijzigt, kun je een stand bewaren en (automatisch) terugzetten. De robot verandert pas bij "Opslaan naar robot". Heeft de robot meer kaarten, dan bewerk je de kaart die hij op dat moment gebruikt; het nulpunt wordt per kaart bewaard.

De kaart gebruikt de huisstijl van deze installatie en laadt daarvoor `/local/tb/common.js?v=4`; zonder dat bestand werkt hij niet.

1. Dashboardbron toevoegen: `/ecovacs_tijdelijk/robotkaart.js?v=5`, type JavaScript-module.
2. Kaart toevoegen:

```yaml
type: custom:robot-kaart-card
entity: vacuum.beerbot
```

## Wat er afwijkt van de ingebouwde integratie

Basis is de map `homeassistant/components/ecovacs` van Home Assistant 2026.12.0. Wijzigingen:

- `_deebot_auth.py`: `authentication.py` uit deebot-client 18.7.0 met PR #1920 toegepast.
- `_hw_t90s_pro_omni.py`, `_extra_hardware.py`: apparaatdefinitie uit PR #2012, bij het opstarten geregistreerd voor klasse `298z64`. Wordt overgeslagen zodra deebot-client de klasse zelf kent.
- `config_flow.py`, `controller.py`: gebruiken de module hierboven en geven het wachtwoord door (self-hosted blijft de oude md5-login gebruiken).
- `_map_editor.py`, `services.py`, `services.yaml`, `vacuum.py`: de vier extra acties.
- `__init__.py`, `www/robotkaart.js`: de dashboardkaart en het pad waarop die wordt aangeboden.
- `manifest.json`: eigen naam en versie; vereist nog steeds deebot-client 18.7.0.
- `translations/en.json`: gegenereerd uit `strings.json`. De schermen zijn daardoor Engels.

## Installeren

1. Home Assistant → Marketplace → aangepaste repository toevoegen: `beercpd831/ecovacs-t90s-tijdelijk`, type integratie.
2. Downloaden en Home Assistant herstarten.
3. Instellingen → Apparaten & diensten → Ecovacs toevoegen: **Cloud**, e-mailadres, wachtwoord, land. Vul daarna de code in die Ecovacs mailt.

## Verwijderen

Verwijder de integratie in de Marketplace en herstart Home Assistant. De ingebouwde integratie neemt het dan weer over; de koppeling met het account blijft staan.

## Status

- Inloggen via login2 met e-mailcode: werkt (3-12-2026).
- T90S PRO OMNI (`298z64`) verschijnt met entiteiten, posities uitlezen werkt.
- Schoonmaken, kaart en kamers met deze definitie: niet getest.
- No-go-zones lezen, toevoegen en verwijderen: werkt (3-12-2026, firmware 1.75.1). Ook een achthoek wordt opgeslagen.
- No-mop-zones schrijven: niet getest.

## Licentie en herkomst

GPL-3.0-or-later, zie `LICENSE` en `NOTICE.md`.
