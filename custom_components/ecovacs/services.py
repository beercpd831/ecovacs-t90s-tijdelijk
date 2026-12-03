"""Ecovacs services."""

import probatio

from homeassistant.components.vacuum import DOMAIN as VACUUM_DOMAIN
from homeassistant.core import HomeAssistant, SupportsResponse, callback
from homeassistant.helpers import config_validation as cv, service

from .const import DOMAIN

SERVICE_RAW_GET_POSITIONS = "raw_get_positions"
SERVICE_RAW_COMMAND = "raw_command"


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Set up services."""

    # Vacuum Services
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        SERVICE_RAW_GET_POSITIONS,
        entity_domain=VACUUM_DOMAIN,
        schema=None,
        func="async_raw_get_positions",
        supports_response=SupportsResponse.ONLY,
    )

    # TEMPORARY (not in the built-in integration): send any command and return
    # the raw response, used to read and edit virtual walls / no-mop zones
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        SERVICE_RAW_COMMAND,
        entity_domain=VACUUM_DOMAIN,
        schema=cv.make_entity_service_schema(
            {
                probatio.Required("command"): cv.string,
                probatio.Optional("params"): dict,
            },
        ),
        func="async_raw_command",
        supports_response=SupportsResponse.ONLY,
    )
