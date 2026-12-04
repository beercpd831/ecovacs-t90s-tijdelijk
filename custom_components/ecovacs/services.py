"""Ecovacs services."""

from enum import StrEnum

import probatio

from homeassistant.components.vacuum import DOMAIN as VACUUM_DOMAIN
from homeassistant.core import HomeAssistant, SupportsResponse, callback
from homeassistant.helpers import config_validation as cv, service

from .const import DOMAIN


class EcovacsService(StrEnum):
    """Store keys for Ecovacs services."""

    RAW_GET_POSITIONS = "raw_get_positions"
    # TEMPORARY additions, not in the built-in integration
    RAW_COMMAND = "raw_command"
    GET_MAP_ZONES = "get_map_zones"
    SET_MAP_ZONE = "set_map_zone"
    DELETE_MAP_ZONE = "delete_map_zone"
    GET_MAP_OUTLINES = "get_map_outlines"
    SET_MAP_OUTLINES = "set_map_outlines"


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Set up services."""

    # Vacuum Services
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.RAW_GET_POSITIONS,
        entity_domain=VACUUM_DOMAIN,
        schema=None,
        func="async_raw_get_positions",
        supports_response=SupportsResponse.ONLY,
    )

    # TEMPORARY additions, not in the built-in integration
    _point = probatio.All([probatio.Coerce(float)], probatio.Length(min=2, max=2))
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.RAW_COMMAND,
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
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.GET_MAP_ZONES,
        entity_domain=VACUUM_DOMAIN,
        schema=cv.make_entity_service_schema(
            {probatio.Optional("types"): probatio.All(cv.ensure_list, [cv.string])},
        ),
        func="async_get_map_zones",
        supports_response=SupportsResponse.ONLY,
    )
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.SET_MAP_ZONE,
        entity_domain=VACUUM_DOMAIN,
        schema=cv.make_entity_service_schema(
            {
                probatio.Required("points"): probatio.All(
                    [_point], probatio.Length(min=2, max=64)
                ),
                probatio.Optional("zone_type", default="vw"): cv.string,
                probatio.Optional("zone_id"): cv.string,
                probatio.Optional("map_id"): cv.string,
                probatio.Optional("subtype"): cv.string,
            },
        ),
        func="async_set_map_zone",
        supports_response=SupportsResponse.ONLY,
    )
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.DELETE_MAP_ZONE,
        entity_domain=VACUUM_DOMAIN,
        schema=cv.make_entity_service_schema(
            {
                probatio.Required("zone_id"): cv.string,
                probatio.Optional("zone_type", default="vw"): cv.string,
                probatio.Optional("map_id"): cv.string,
            },
        ),
        func="async_delete_map_zone",
        supports_response=SupportsResponse.ONLY,
    )
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.GET_MAP_OUTLINES,
        entity_domain=VACUUM_DOMAIN,
        schema=None,
        func="async_get_map_outlines",
        supports_response=SupportsResponse.ONLY,
    )
    service.async_register_platform_entity_service(
        hass,
        DOMAIN,
        EcovacsService.SET_MAP_OUTLINES,
        entity_domain=VACUUM_DOMAIN,
        schema=cv.make_entity_service_schema(
            {
                probatio.Required("rooms"): probatio.All(
                    [
                        {
                            probatio.Required("key"): cv.string,
                            probatio.Required("points"): [list],
                        }
                    ],
                    probatio.Length(min=1, max=32),
                ),
                probatio.Optional("map_id"): cv.string,
            },
        ),
        func="async_set_map_outlines",
        supports_response=SupportsResponse.ONLY,
    )
