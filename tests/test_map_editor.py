"""Tests for the map zone helpers, using data captured from the real robot."""
import asyncio

import pytest

from custom_components.ecovacs import _map_editor as me
from homeassistant.exceptions import HomeAssistantError

VW = "KLUv/SCFdQIAdANbWyIwIiwiMSIsIjIxNzAiLCI1MTAiLCI0NzI1LTUyOF0sWzE2MjkwIiwiMjg4ODY5NjkxIl1dCABOHThmIrjb2dhX4jGvXWojADKd"
CT = "KLUv/SCOpQIApANbWyI4IiwiMyIsIjEiLCIyNDE4IiwiLTYwNDU2NDA5NjAiXSxbIjEwMSIsIi0yNzU3NDA2NzEwIl1dCQAxXmR4TMyEnO1WxcUI2QFJZF4cGHMM"
NA = "KLUv/SBzdQEAsFtbIjAiLDI1MC4wIiwiOTAyNS00XV0JAFEwoKcMgAMxOXzhARgM0zTu9K0rAg=="
EMPTY = "KLUv/SACEQAAW10="


def test_decode_and_parse_vw():
    zones = [me.parse_zone("vw", s) for s in me.decode_subsets(VW)]
    assert [z["id"] for z in zones] == ["0", "1"]
    assert zones[0]["points"] == [[2170, 510], [4725, 510], [4725, -528], [2170, -528]]
    assert zones[1]["points"] == [[2160, -290], [2888, -290], [2888, -2691], [2160, -2691]]
    assert zones[0]["meta"] == ["1"]


def test_parse_carpet_and_float_layer():
    ct = [me.parse_zone("ct", s) for s in me.decode_subsets(CT)]
    assert ct[0]["id"] == "8" and ct[0]["meta"] == ["3", "1"]
    assert ct[0]["points"] == [[2418, -60], [2418, -4560], [6409, -4560], [6409, -60]]
    na = [me.parse_zone("na", s) for s in me.decode_subsets(NA)]
    assert na[0]["points"] == [[250, 900], [250, 50], [-450, 50], [-450, 900]]


def test_empty_and_unknown_type():
    assert me.decode_subsets(EMPTY) == []
    assert me.parse_zone("zz", ["0", "a", "b"])["points"] is None


def test_build_params_match_what_the_app_sends():
    # captured from the Ecovacs app on 2026-12-03
    assert me.build_set_params("24229858", "vw", [[2943, 208], [3529, 208], [3529, -378], [2943, -378]], None) == {
        "mid": "24229858",
        "subsets": [{"type": "vw", "act": "add", "value": "[2943,208,3529,208,3529,-378,2943,-378]", "isCustom": "1"}],
    }
    assert me.build_set_params("24229858", "vw", [[2156, 489], [4706, 489], [4706, -541], [2156, -541]], "0") == {
        "mid": "24229858",
        "subsets": [{"type": "vw", "act": "mod", "value": "[2156,489,4706,489,4706,-541,2156,-541]", "mssid": "0", "isCustom": "1"}],
    }
    assert me.build_delete_params("24229858", "vw", "2") == {
        "mid": "24229858",
        "subsets": [{"type": "vw", "act": "del", "mssid": "2"}],
    }


def test_rounding_and_validation():
    assert me.points_to_value([[1.4, 2.6], [3, -4.5]]) in ("[1,3,3,-4]", "[1,3,3,-5]")
    with pytest.raises(HomeAssistantError):
        me.points_to_value([[1, 2]])
    with pytest.raises(HomeAssistantError):
        me.build_set_params("1", "ar", [[0, 0], [1, 1]], None)
    with pytest.raises(HomeAssistantError):
        me.build_delete_params("1", "ar", "0")


def test_carpet_params_match_what_the_app_sends():
    # captured from the Ecovacs app on 2026-12-03 22:39-22:41
    pts = [[4744, 4815], [4744, 2815], [6144, 2815], [6144, 4815]]
    assert me.build_set_params("24229858", "ct", pts, None, "1")["subsets"] == [
        {"type": "ct", "act": "add", "subtype": "1", "value": "[4744,4815,4744,2815,6144,2815,6144,4815]", "isCustom": "1"}
    ]
    # round carpet: centre and size
    assert me.build_set_params("24229858", "ct", [[1089, -2613], [1802, 1802]], None)["subsets"] == [
        {"type": "ct", "act": "add", "subtype": "1", "value": "[1089,-2613,1802,1802]", "isCustom": "1"}
    ]
    moved = [[3381, 4458], [3381, 2458], [4781, 2458], [4781, 4458]]
    assert me.build_set_params("24229858", "ct", moved, "2", "0")["subsets"] == [
        {"type": "ct", "act": "mod", "mssid": "2", "subtype": "0", "value": "[3381,4458,3381,2458,4781,2458,4781,4458]", "isCustom": "1"}
    ]
    assert me.build_delete_params("24229858", "ct", "13")["subsets"] == [{"type": "ct", "act": "del", "mssid": "13"}]
    with pytest.raises(HomeAssistantError):
        me.build_set_params("1", "ct", pts, None, "7")
    with pytest.raises(HomeAssistantError):
        me.build_set_params("1", "vw", pts, None, "1")


def test_line_and_round_carpet_parse():
    assert me.parse_zone("vw", ["2", "1", "3035", "136", "4801", "3710"])["points"] == [[3035, 136], [4801, 3710]]
    z = me.parse_zone("ct", ["13", "1", "1", "1089", "-2613", "1802", "1802"])
    assert z["points"] == [[1089, -2613], [1802, 1802]] and z["meta"] == ["1", "1"]


def test_response_body():
    ok = {"ret": "ok", "resp": {"body": {"code": 0, "msg": "ok"}}}
    assert me.response_body(ok, "x") == {"code": 0, "msg": "ok"}
    with pytest.raises(HomeAssistantError, match="20011"):
        me.response_body({"ret": "ok", "resp": {"body": {"code": 20011, "msg": "format error"}}}, "x")
    with pytest.raises(HomeAssistantError):
        me.response_body({"ret": "fail"}, "x")


def test_vacuum_methods_end_to_end_with_fake_device():
    from deebot_client.commands.json.custom import CustomCommand
    from custom_components.ecovacs import vacuum

    sent = []

    class Dev:
        async def execute_command(self, c):
            name = getattr(c, "NAME", "pos")
            args = getattr(c, "_args", None)
            sent.append((name, args))
            if name == "getMapSet_V2":
                data = {"vw": VW, "ct": CT, "mw": EMPTY}[args["type"]]
                return {"ret": "ok", "resp": {"body": {"code": 0, "data": {"subsets": data, "type": args["type"]}}}}
            if name == "setMapSet_V2":
                return {"ret": "ok", "resp": {"body": {"code": 0, "msg": "ok"}}}
            return {"ret": "ok", "resp": {"body": {"code": 0, "data": {"mid": "24229858", "chargePos": [{"x": -118, "y": -32}], "deebotPos": {"x": -118, "y": -32}}}}}

    class Pos:
        NAME = "getPos"

    class Cap:
        class custom:
            set = CustomCommand

        class map:
            class position:
                get = [Pos()]

    class E:
        _capability = Cap
        _device = Dev()
        async_raw_command = vacuum.EcovacsVacuum.async_raw_command
        async_raw_get_positions = vacuum.EcovacsVacuum.async_raw_get_positions
        _async_map_positions = vacuum.EcovacsVacuum._async_map_positions

    e = E()
    res = asyncio.run(vacuum.EcovacsVacuum.async_get_map_zones(e))
    assert res["map_id"] == "24229858"
    assert [(z["type"], z["id"]) for z in res["zones"]] == [("vw", "0"), ("vw", "1"), ("ct", "8"), ("ct", "10")]
    assert res["dock"] == [{"x": -118, "y": -32}]
    sent.clear()
    out = asyncio.run(vacuum.EcovacsVacuum.async_set_map_zone(e, [[0, 0], [10, 0], [10, 10], [0, 10]], "vw", None, "24229858"))
    assert out == {"code": 0, "msg": "ok"}
    assert sent == [("setMapSet_V2", {"mid": "24229858", "subsets": [{"type": "vw", "act": "add", "value": "[0,0,10,0,10,10,0,10]", "isCustom": "1"}]})]
    sent.clear()
    asyncio.run(vacuum.EcovacsVacuum.async_delete_map_zone(e, "2"))
    assert sent[-1] == ("setMapSet_V2", {"mid": "24229858", "subsets": [{"type": "vw", "act": "del", "mssid": "2"}]})
