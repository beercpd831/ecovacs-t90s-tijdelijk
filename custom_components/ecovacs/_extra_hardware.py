"""Register device classes deebot-client does not know yet (TEMPORARY)."""

from __future__ import annotations

import importlib
import logging

from deebot_client import hardware
from deebot_client.models import StaticDeviceInfo

from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

# DEEBOT T90S PRO OMNI, EU variant (DeebotUniverse/client.py PR #2012)
_CLASS = "298z64"


def _load() -> StaticDeviceInfo | None:
    """Return the vendored definition, or None when the library has its own."""
    try:
        importlib.import_module(f"deebot_client.hardware.{_CLASS}")
    except ModuleNotFoundError:
        pass
    else:
        return None
    module = importlib.import_module("._hw_t90s_pro_omni", __package__)
    return module.get_device_info()


async def async_register_extra_hardware(hass: HomeAssistant) -> None:
    """Make deebot-client recognise the T90S PRO OMNI (298z64)."""
    if _CLASS in hardware._DEVICES:  # noqa: SLF001
        return
    try:
        info = await hass.async_add_executor_job(_load)
    except Exception:
        _LOGGER.exception("Could not load the vendored %s definition", _CLASS)
        return
    if info is None:
        _LOGGER.warning(
            "deebot-client now supports %s natively; the vendored definition is unused",
            _CLASS,
        )
        return
    hardware._DEVICES[_CLASS] = info  # noqa: SLF001
    hardware._NOT_FOUND.discard(_CLASS)  # noqa: SLF001
    _LOGGER.info("Registered vendored device definition for %s", _CLASS)
