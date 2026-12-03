# Herkomst

Deze repository bevat aangepaste kopieën van werk van anderen.

- **Home Assistant Core** (Apache License 2.0), tag 2026.11.3, map `homeassistant/components/ecovacs`.
  https://github.com/home-assistant/core
  Gewijzigd op 3-12-2026: zie "Wat er afwijkt" in `README.md`.
- **deebot-client** (GPL-3.0-or-later), versie 18.7.0, `deebot_client/authentication.py`.
  https://github.com/DeebotUniverse/client.py
  Opgenomen als `custom_components/ecovacs/_deebot_auth.py`, met PR #1920 (erwindouna) toegepast.
- **deebot-client PR #2012** (billraff), `deebot_client/hardware/p5dr5n.py`.
  Opgenomen als `custom_components/ecovacs/_hw_t90s_pro_omni.py`.

Het geheel wordt verspreid onder GPL-3.0-or-later (`LICENSE`). De Apache-2.0-licentie van Home Assistant Core
staat op https://github.com/home-assistant/core/blob/dev/LICENSE.md.
