"""Read and edit map zones of newer DEEBOT models (TEMPORARY, not in core).

Protocol learned from the Ecovacs app (Android) on a DEEBOT T90S PRO OMNI
(298z64, firmware 1.75.1):

- read:  getMapSet_V2 {mid, type}  -> subsets: base64 + zstd JSON, one list
         per zone: [id, <meta...>, x1, y1, x2, y2, ...] in millimetres
- write: setMapSet_V2 {mid, subsets: [{type, act, value, mssid, isCustom}]}
         act add (no mssid) / mod / del; value "[x1,y1,x2,y2,...]"

Shapes, as the app sends them:
- vw/mw rectangle: four corners; vw line: two points (four numbers)
- ct (carpet) rectangle: four corners; round carpet: "[cx,cy,width,height]"
- ct carries "subtype": 0 = as on the floor, 1 = vacuum only, 2 = pass only,
  3 = no access. When read back it is the first field after the id.
"""

from __future__ import annotations

import re
from typing import Any

from deebot_client.rs.util import decompress_base64_data
import orjson

from homeassistant.exceptions import HomeAssistantError

CMD_GET = "getMapSet_V2"
CMD_SET = "setMapSet_V2"

# Number of leading fields (including the id) before the coordinates start
_LEADING_FIELDS = {"vw": 2, "mw": 2, "na": 2, "ct": 3, "gd": 4}
EDITABLE_TYPES = ("vw", "mw", "ct")
CARPET_SUBTYPES = ("0", "1", "2", "3")
DEFAULT_TYPES = ("vw", "mw", "ct")


CMD_GET_INFO = "getMapInfo_V2"
CMD_SET_INFO = "setMapInfo_V2"
# Room outlines ("walls"): getMapInfo_V2 {mid, type "1"} -> info = base64 + zstd of
# [["1", "<key>;x,y,<kind>;x,y,<kind>;...", ...]], one text per room, millimetres.
# <kind> belongs to the edge that ends in that point: 1 outer wall, 2 wall
# between two rooms, 3-1-0 open boundary (door or split line).
# Write: setMapInfo_V2 {mid, type "1", info: ["1", "<room>", ...]}, always all rooms.
OUTLINE_TYPE = "1"
_OUTLINE_KIND = re.compile(r"^\d+(-\d+)*$")
_OUTLINE_KEY = re.compile(r"^\d+$")


def parse_outline_texts(texts: list[Any]) -> list[dict[str, Any]]:
    """Turn the per-room outline texts into [{key, points: [[x, y, kind]]}]."""
    rooms: list[dict[str, Any]] = []
    for text in texts:
        key, *parts = str(text).split(";")
        try:
            points = [
                [int(x), int(y), kind]
                for x, y, kind in (part.split(",") for part in parts)
            ]
        except ValueError as err:
            raise HomeAssistantError(f"Unexpected outline data: {text}") from err
        rooms.append({"key": key, "points": points})
    return rooms


def parse_outlines(value: str) -> list[dict[str, Any]]:
    """Decode the compressed info string of a getMapInfo_V2 type 1 response."""
    data = orjson.loads(decompress_base64_data(value))
    if isinstance(data, list) and len(data) == 1 and isinstance(data[0], list):
        data = data[0]
    if not isinstance(data, list) or not data:
        raise HomeAssistantError("Unexpected outline data")
    return parse_outline_texts(data[1:])


def build_outline_params(map_id: str, rooms: list[dict[str, Any]]) -> dict[str, Any]:
    """Build the setMapInfo_V2 parameters that replace all room outlines."""
    if not map_id:
        raise HomeAssistantError("No map id")
    if not rooms:
        raise HomeAssistantError("No rooms given")
    texts: list[str] = []
    keys: set[str] = set()
    for room in rooms:
        key = str(room.get("key", ""))
        points = room.get("points") or []
        if not _OUTLINE_KEY.match(key) or key in keys:
            raise HomeAssistantError(f"Invalid or repeated room key: {key!r}")
        keys.add(key)
        if len(points) < 3:
            raise HomeAssistantError(f"Room {key} needs at least three points")
        parts = [key]
        for point in points:
            if len(point) != 3:
                raise HomeAssistantError(f"Room {key}: a point is [x, y, kind]")
            x, y, kind = point
            if not _OUTLINE_KIND.match(str(kind)):
                raise HomeAssistantError(f"Room {key}: invalid kind {kind!r}")
            if float(x) != int(x) or float(y) != int(y):
                raise HomeAssistantError(f"Room {key}: coordinates must be whole mm")
            parts.append(f"{int(x)},{int(y)},{kind}")
        texts.append(";".join(parts))
    return {"mid": str(map_id), "type": OUTLINE_TYPE, "info": [OUTLINE_TYPE, *texts]}


def decode_subsets(value: str) -> list[list[Any]]:
    """Decode the compressed subsets string of a getMapSet_V2 response."""
    data = orjson.loads(decompress_base64_data(value))
    if not isinstance(data, list):
        raise HomeAssistantError("Unexpected map set data")
    return data


def parse_zone(zone_type: str, subset: list[Any]) -> dict[str, Any]:
    """Turn one subset into {id, meta, points}; points is None when unknown."""
    result: dict[str, Any] = {"type": zone_type, "id": str(subset[0]), "raw": subset}
    leading = _LEADING_FIELDS.get(zone_type)
    if leading is None:
        result["points"] = None
        return result
    coords = subset[leading:]
    result["meta"] = [str(v) for v in subset[1:leading]]
    if len(coords) < 4 or len(coords) % 2:
        result["points"] = None
        return result
    try:
        numbers = [round(float(v)) for v in coords]
    except (TypeError, ValueError):
        result["points"] = None
        return result
    result["points"] = [
        [numbers[i], numbers[i + 1]] for i in range(0, len(numbers), 2)
    ]
    return result


def points_to_value(points: list[list[float]]) -> str:
    """Format points the way the app does: "[x1,y1,x2,y2,...]" in whole mm."""
    if len(points) < 2:
        raise HomeAssistantError("A zone needs at least two points")
    flat: list[str] = []
    for point in points:
        if len(point) != 2:
            raise HomeAssistantError("Every point needs an x and a y value")
        flat.extend(str(round(float(v))) for v in point)
    return "[" + ",".join(flat) + "]"


def build_set_params(
    map_id: str,
    zone_type: str,
    points: list[list[float]],
    zone_id: str | None,
    subtype: str | None = None,
) -> dict[str, Any]:
    """Build the setMapSet_V2 parameters to add (no id) or modify a zone."""
    _check_editable(zone_type)
    subset: dict[str, Any] = {
        "type": zone_type,
        "act": "add" if zone_id is None else "mod",
    }
    if zone_id is not None:
        subset["mssid"] = str(zone_id)
    if zone_type == "ct":
        # a carpet always carries its mode; the app adds new ones as "vacuum only"
        subtype = "1" if subtype is None else str(subtype)
        if subtype not in CARPET_SUBTYPES:
            raise HomeAssistantError(
                f"Carpet subtype must be one of {CARPET_SUBTYPES}, got {subtype}"
            )
        subset["subtype"] = subtype
    elif subtype is not None:
        raise HomeAssistantError("Only carpets (ct) have a subtype")
    subset["value"] = points_to_value(points)
    subset["isCustom"] = "1"
    return {"mid": str(map_id), "subsets": [subset]}


def build_delete_params(map_id: str, zone_type: str, zone_id: str) -> dict[str, Any]:
    """Build the setMapSet_V2 parameters to delete a zone."""
    _check_editable(zone_type)
    return {
        "mid": str(map_id),
        "subsets": [{"type": zone_type, "act": "del", "mssid": str(zone_id)}],
    }


def _check_editable(zone_type: str) -> None:
    if zone_type not in EDITABLE_TYPES:
        raise HomeAssistantError(
            f"Zone type {zone_type} cannot be edited (allowed: {EDITABLE_TYPES})"
        )


def response_body(response: dict[str, Any], command: str) -> dict[str, Any]:
    """Return resp.body of a raw command response, raising on a device error."""
    body = (response.get("resp") or {}).get("body") or {}
    if response.get("ret") != "ok" or body.get("code") != 0:
        raise HomeAssistantError(
            f"{command} failed: {body.get('code')} {body.get('msg')}"
            if body
            else f"{command} failed: {response}"
        )
    return body
