"""Miaoli Dahu strawberry trip planner."""
from __future__ import annotations

import json
import os
import time
import math
from datetime import datetime, timezone, timedelta
from pathlib import Path

from flask import Flask, jsonify, render_template, request
import requests

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__)
CWA_DATA_ID = "F-D0047-013"
CWA_WEEK_DATA_ID = "F-D0047-015"
CWA_ENDPOINT = f"https://opendata.cwa.gov.tw/api/v1/rest/datastore/{CWA_DATA_ID}"
WEATHER_CACHE_SECONDS = 30 * 60
_weather_cache = {"expires": 0, "payload": None}
TDX_TOKEN_URL = "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token"
TDX_API_ROOT = "https://tdx.transportdata.tw/api/basic/v2/Bus"
TDX_CACHE_SECONDS = 60
_tdx_token_cache = {"token": None, "expires": 0}
_tdx_routes_cache = {"payload": None, "expires": 0}
_tdx_planner_cache = {"payload": None, "expires": 0}

TDX_ROUTES = [
    {"code": "5656", "name": "苗栗－大湖", "operator": "公路客運", "description": "苗栗車站經汶水、大湖酒莊至大湖市區。", "kind": "InterCity", "api_name": "5656", "stops": ["苗栗", "汶水", "大湖酒莊", "大湖"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=56560&rn=1797850049374&lan=C"},
    {"code": "5656A", "name": "苗栗－大湖，繞駛學校、延駛南湖國小", "operator": "公路客運", "description": "部分班次繞駛學校並延伸南湖國小，請留意當日班表。", "kind": "InterCity", "api_name": "5656", "stops": ["苗栗", "南湖國小", "大湖"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=5656A&rn=1797850635038&lan=C"},
    {"code": "101B", "name": "高鐵苗栗站－雪霸管理處", "operator": "台灣好行／苗栗縣市區公車", "description": "由高鐵苗栗站前往雪霸管理處（汶水遊客中心），可於汶水轉乘 5656。", "kind": "City", "api_name": "101B", "stops": ["高鐵苗栗站", "雪霸管理處", "汶水"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=0737B&lan=C"},
    {"code": "5655", "name": "大湖－卓蘭（經八份）", "operator": "公路客運", "description": "往返大湖與卓蘭，行經八份。", "kind": "InterCity", "api_name": "5655", "stops": ["大湖", "八份", "卓蘭"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=56550&rn=1797850309737&lan=C"},
    {"code": "5663", "name": "大湖－卓蘭（經景文）", "operator": "公路客運", "description": "往返大湖與卓蘭，行經景文。", "kind": "InterCity", "api_name": "5663", "stops": ["大湖", "景文", "卓蘭"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=56630&rn=1797850336883&lan=C"},
    {"code": "5661", "name": "大湖－中興", "operator": "公路客運", "description": "往返大湖市區與泰安鄉中興方向。", "kind": "InterCity", "api_name": "5661", "stops": ["大湖", "中興"], "url": "https://www.taiwanbus.tw/eBUSPage/Query/QueryResult.aspx?rno=56610&rn=1797850354175&lan=C"},
]

PLANNER_DIRECTION_INDEX = {
    "5656": {"outbound": 0, "return": 1}, "5656A": {"outbound": 0, "return": 1},
    "5655": {"outbound": 1, "return": 0}, "5663": {"outbound": 1, "return": 0},
    "5661": {"outbound": 1, "return": 0}, "101B": {"outbound": 0, "return": 1},
}


def load_farms():
    with (BASE_DIR / "data" / "farms.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_varieties():
    with (BASE_DIR / "data" / "varieties.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_guide_cards():
    with (BASE_DIR / "data" / "guide_cards.json").open(encoding="utf-8") as f:
        return json.load(f)


def _mock_weather(reason="目前顯示備援天氣情境；請以中央氣象署預報為準。"):
    now = datetime.now(timezone(timedelta(hours=8)))
    forecasts = [
        {"time": (now + timedelta(hours=3 * i)).strftime("%m/%d %H:%M"), "weather": ["多雲時晴", "晴時多雲", "短暫陣雨", "多雲"][(i // 2) % 4], "temperature": 20 + (i % 5), "rain_probability": 20 if i % 3 else 50, "comfort": "稍有寒意" if i % 3 == 0 else "舒適"}
        for i in range(8)
    ]
    week_forecasts = []
    for offset in range(7):
        day = now.date() + timedelta(days=offset)
        conditions = ["多雲時晴", "晴時多雲", "短暫陣雨", "多雲"]
        def period(label, shift):
            base = 21 + ((offset + shift) % 5)
            rain = 50 if (offset + shift) % 3 == 0 else 20
            return {"label": label, "weather": conditions[(offset + shift) % len(conditions)],
                    "temperature": f"{base - 2}°C ~ {base + 3}°C", "comfort": "稍有寒意" if base < 23 else "舒適",
                    "rain_probability": rain}
        week_forecasts.append({"date": f"{day.month}/{day.day} {('一', '二', '三', '四', '五', '六', '日')[day.weekday()]}",
                               "day": period("白天", 0), "night": period("晚上", 1)})
    return {"is_mock": True, "hint": reason, "location": "苗栗縣大湖鄉", "updated_at": now.isoformat(timespec="minutes"),
            "forecasts": forecasts, "week_forecasts": week_forecasts}


def _field(obj, upper_name, lower_name=None, default=None):
    """Read CWA fields across the old lower-case and newer upper-case JSON shapes."""
    if not isinstance(obj, dict):
        return default
    lower_name = lower_name or upper_name[:1].lower() + upper_name[1:]
    return obj.get(upper_name, obj.get(lower_name, default))


def _item_value(item, value_names=()):
    values = _field(item, "ElementValue", "elementValue", [])
    if not values:
        return None
    value = _field(values[0], "Value", "value")
    if value not in (None, "", "-"):
        return value
    for name in value_names:
        value = _field(values[0], name)
        if value not in (None, "", "-"):
            return value
    return None


def _element_series(element):
    return _field(element, "Time", "time", []) if element else []


def _series_time(item):
    return _field(item, "StartTime", "startTime") or _field(item, "DataTime", "dataTime") or _field(item, "EndTime", "endTime")


def _time_key(value):
    return str(value or "").replace("T", " ")[:19]


def _get_cwa_location(api_key, data_id):
    endpoint = f"https://opendata.cwa.gov.tw/api/v1/rest/datastore/{data_id}"
    response = requests.get(endpoint, params={"Authorization": api_key, "format": "JSON", "LocationName": "大湖鄉"}, timeout=8)
    response.raise_for_status()
    body = response.json()
    records = _field(body, "Records", "records", {})
    locations = _field(records, "Locations", "locations", [])
    place_groups = locations if isinstance(locations, list) else [locations]
    place_list = []
    for group in place_groups:
        grouped_locations = _field(group, "Location", "location", [])
        if isinstance(grouped_locations, dict):
            grouped_locations = [grouped_locations]
        if isinstance(grouped_locations, list):
            place_list.extend(place for place in grouped_locations if isinstance(place, dict))

    def place_name(place):
        return str(_field(place, "LocationName", "locationName", ""))

    location = next((place for place in place_list if place_name(place) == "大湖鄉"), None)
    if location is None:
        location = next((place for place in place_list if "大湖" in place_name(place)), None)
    if location is None and len(place_list) == 1:
        location = place_list[0]
    if not location:
        records_keys = list(records.keys())[:20] if isinstance(records, dict) else []
        place_names = [place_name(place) for place in place_list[:8]]
        app.logger.warning("CWA Dahu location not found; records keys=%s; first location names=%s", records_keys, place_names)
        raise ValueError("預報資料中找不到大湖鄉")
    weather_elements = _field(location, "WeatherElement", "weatherElement", [])
    if isinstance(weather_elements, dict):
        weather_elements = [weather_elements]
    elements = {_field(item, "ElementName", "elementName"): item for item in weather_elements or [] if isinstance(item, dict)}
    return elements


def _fetch_three_day(elements):
    wx = elements.get("Wx") or elements.get("天氣現象")
    temp = elements.get("T") or elements.get("溫度")
    comfort = (elements.get("CI") or elements.get("ComfortIndex") or elements.get("舒適度指數")
               or elements.get("舒適度指數描述") or elements.get("ComfortIndexDescription"))
    pop = (elements.get("PoP3h") or elements.get("PoP6h") or elements.get("PoP")
           or elements.get("3小時降雨機率") or elements.get("6小時降雨機率") or elements.get("降雨機率"))
    wx_times = _field(wx, "Time", "time", []) if wx else []
    if not wx_times:
        raise ValueError("預報資料沒有天氣時段")
    temperatures_by_time = {
        _time_key(_series_time(item)): _item_value(item, ("Temperature", "溫度"))
        for item in _element_series(temp)
        if _series_time(item)
    }
    comfort_by_time = {
        _time_key(_series_time(item)): _item_value(item, ("ComfortIndexDescription", "ComfortIndex", "舒適度指數描述"))
        for item in _element_series(comfort)
        if _series_time(item)
    }
    forecasts = []
    pop_times = _element_series(pop)
    for index, item in enumerate(wx_times):
        phenomenon = _item_value(item, ("Weather", "WeatherDescription", "天氣現象")) or "資料未提供"
        start_time = _field(item, "StartTime", "startTime", "近期")
        end_time = _field(item, "EndTime", "endTime")
        display_time = str(start_time).replace("T", " ")[:16]
        if end_time and end_time != start_time:
            display_time += f"–{str(end_time).replace('T', ' ')[11:16]}"
        rain_item = pop_times[min(index, len(pop_times) - 1)] if pop_times else None
        comfort_value = comfort_by_time.get(_time_key(start_time))
        forecasts.append({"time": display_time, "weather": phenomenon,
                          "temperature": temperatures_by_time.get(_time_key(start_time)),
                          "rain_probability": _item_value(rain_item, ("ProbabilityOfPrecipitation", "降雨機率")) if rain_item else None,
                          "comfort": _comfort_label(comfort_value)})
    return forecasts


def _comfort_label(value):
    text = str(value or "").strip()
    if text in ("", "-", "--"):
        return "資料未提供"
    if any(word in text for word in ("寒冷", "寒意", "冷")):
        return text
    if any(word in text for word in ("中暑", "悶熱", "炎熱")):
        return text
    if any(word in text for word in ("舒適", "怡人")):
        return text
    # Some weekly datasets provide numeric comfort-index descriptions only.
    try:
        score = int(float(text))
    except ValueError:
        return text
    if score <= 10:
        return "非常寒冷"
    if score <= 15:
        return "寒冷"
    if score <= 19:
        return "稍有寒意"
    if score <= 26:
        return "舒適"
    if score <= 30:
        return "悶熱"
    return "易中暑"


def _week_group_for(item):
    start = str(_series_time(item) or "")
    try:
        local = datetime.fromisoformat(start.replace("Z", "+00:00"))
    except ValueError:
        return None
    hour = local.hour
    period = "day" if 6 <= hour < 18 else "night"
    date = local.date()
    if period == "night" and hour < 6:
        date -= timedelta(days=1)
    return date.isoformat(), period


def _fetch_week(elements):
    wx = elements.get("Wx") or elements.get("天氣現象")
    temperature = elements.get("溫度") or elements.get("平均溫度") or elements.get("Temperature") or elements.get("T")
    minimum = elements.get("最低溫度") or elements.get("MinTemperature")
    maximum = elements.get("最高溫度") or elements.get("MaxTemperature")
    pop = (elements.get("PoP") or elements.get("ProbabilityOfPrecipitation") or elements.get("降雨機率")
           or elements.get("12小時降雨機率") or elements.get("6小時降雨機率"))
    comfort_elements = [elements[name] for name in (
        "舒適度指數描述", "ComfortIndexDescription", "最大舒適度指數描述", "MaxComfortIndexDescription",
        "最小舒適度指數描述", "MinComfortIndexDescription", "最大舒適度指數", "MaxComfortIndex",
        "最小舒適度指數", "MinComfortIndex", "舒適度指數", "ComfortIndex",
    ) if name in elements]
    if not _element_series(wx):
        raise ValueError("一週預報資料沒有天氣時段")

    groups = {}
    series_fields = {
        "weather": (wx, ("Weather", "WeatherDescription", "天氣現象")),
        "temperature": (temperature, ("Temperature", "溫度")),
        "minimum": (minimum, ("MinTemperature", "最低溫度")),
        "maximum": (maximum, ("MaxTemperature", "最高溫度")),
        "rain_probability": (pop, ("ProbabilityOfPrecipitation", "降雨機率")),
        "comfort": (comfort_elements, ("ComfortIndexDescription", "MaxComfortIndexDescription", "MinComfortIndexDescription",
                                        "MaxComfortIndex", "MinComfortIndex", "ComfortIndex", "舒適度指數描述")),
    }
    for field_name, (element_or_elements, value_names) in series_fields.items():
        elements_to_read = element_or_elements if field_name == "comfort" else [element_or_elements]
        for element in elements_to_read:
            for item in _element_series(element):
                group_key = _week_group_for(item)
                if not group_key:
                    continue
                group = groups.setdefault(group_key, {})
                value = _item_value(item, value_names)
                if value not in (None, "", "-"):
                    group.setdefault(field_name, []).append(value)

    output = []
    today = datetime.now(timezone(timedelta(hours=8))).date()
    for offset in range(7):
        day = today + timedelta(days=offset)
        date_key = day.isoformat()
        periods = {}
        for period_key, title in (("day", "白天"), ("night", "晚上")):
            values = groups.get((date_key, period_key), {})
            lows = values.get("minimum", [])
            highs = values.get("maximum", [])
            numeric_temps = []
            for raw in lows + highs + values.get("temperature", []):
                try:
                    numeric_temps.append((float(raw), raw))
                except (TypeError, ValueError):
                    pass
            temp_range = None
            if numeric_temps:
                low = min(((float(raw), raw) for raw in lows), default=min(numeric_temps), key=lambda pair: pair[0])[1]
                high = max(((float(raw), raw) for raw in highs), default=max(numeric_temps), key=lambda pair: pair[0])[1]
                temp_range = f"{low}°C ~ {high}°C" if float(low) != float(high) else f"{low}°C"
            weather_values = values.get("weather", [])
            comfort_values = values.get("comfort", [])
            rain_values = values.get("rain_probability", [])
            periods[period_key] = {"label": title, "weather": weather_values[0] if weather_values else "資料未提供",
                                   "temperature": temp_range, "comfort": _comfort_label(comfort_values[0] if comfort_values else None),
                                   "rain_probability": rain_values[0] if rain_values else None}
        output.append({"date": f"{day.month}/{day.day} {('一', '二', '三', '四', '五', '六', '日')[day.weekday()]}",
                       "day": periods["day"], "night": periods["night"]})
    return output


def _fetch_cwa_weather(api_key):
    three_day = _get_cwa_location(api_key, CWA_DATA_ID)
    one_week = _get_cwa_location(api_key, CWA_WEEK_DATA_ID)
    forecasts = _fetch_three_day(three_day)
    week_forecasts = _fetch_week(one_week)
    now = datetime.now(timezone(timedelta(hours=8)))
    return {"is_mock": False, "hint": "", "location": "苗栗縣大湖鄉", "updated_at": now.isoformat(timespec="minutes"),
            "forecasts": forecasts, "week_forecasts": week_forecasts}


def get_weather_forecast():
    now = time.monotonic()
    if _weather_cache["payload"] is not None and now < _weather_cache["expires"]:
        return _weather_cache["payload"]
    api_key = os.getenv("CWA_API_KEY")
    if not api_key:
        payload = _mock_weather("尚未設定 CWA_API_KEY，目前顯示備援天氣情境；請以中央氣象署預報為準。")
    else:
        try:
            payload = _fetch_cwa_weather(api_key)
        except Exception as exc:
            app.logger.warning("CWA forecast unavailable: %s", exc)
            payload = _mock_weather("目前無法連線取得氣象署預報，暫時顯示備援天氣情境；請以中央氣象署預報為準。")
    _weather_cache.update(payload=payload, expires=now + WEATHER_CACHE_SECONDS)
    return payload


def _get_tdx_token():
    now = time.monotonic()
    if _tdx_token_cache["token"] and now < _tdx_token_cache["expires"]:
        return _tdx_token_cache["token"]
    client_id = os.getenv("TDX_CLIENT_ID")
    client_secret = os.getenv("TDX_CLIENT_SECRET")
    if not client_id or not client_secret:
        raise RuntimeError("尚未設定 TDX_CLIENT_ID 與 TDX_CLIENT_SECRET")
    response = requests.post(
        TDX_TOKEN_URL,
        data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        timeout=8,
    )
    response.raise_for_status()
    payload = response.json()
    token = payload.get("access_token")
    if not token:
        raise ValueError("TDX 認證回應沒有 access_token")
    expires_in = int(payload.get("expires_in", 3600))
    _tdx_token_cache.update(token=token, expires=now + max(1, expires_in - 60))
    return token


def _localized(value):
    if isinstance(value, dict):
        return value.get("Zh_tw") or value.get("zh_tw") or value.get("En") or value.get("en") or ""
    return value or ""


def _tdx_estimated_route(route, token, kind=None):
    kind = kind or route["kind"]
    if kind == "City":
        path = f"{TDX_API_ROOT}/EstimatedTimeOfArrival/City/MiaoliCounty/{route['api_name']}"
    else:
        path = f"{TDX_API_ROOT}/EstimatedTimeOfArrival/InterCity/{route['api_name']}"
    response = requests.get(path, headers={"Authorization": f"Bearer {token}"}, params={"$format": "JSON"}, timeout=8)
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, list) else []


def _tdx_route_info(route, token, kind=None):
    kind = kind or route["kind"]
    if kind == "City":
        path = f"{TDX_API_ROOT}/Route/City/MiaoliCounty/{route['api_name']}"
    else:
        path = f"{TDX_API_ROOT}/Route/InterCity/{route['api_name']}"
    response = requests.get(path, headers={"Authorization": f"Bearer {token}"}, params={"$format": "JSON"}, timeout=8)
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, list) else []


def _tdx_stops_of_route(route, token, kind=None):
    kind = kind or route["kind"]
    if kind == "City":
        path = f"{TDX_API_ROOT}/StopOfRoute/City/MiaoliCounty/{route['api_name']}"
    else:
        path = f"{TDX_API_ROOT}/StopOfRoute/InterCity/{route['api_name']}"
    response = requests.get(path, headers={"Authorization": f"Bearer {token}"}, params={"$format": "JSON"}, timeout=8)
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, list) else []


def _tdx_schedule(route, token, kind=None):
    kind = kind or route["kind"]
    if kind == "City":
        path = f"{TDX_API_ROOT}/Schedule/City/MiaoliCounty/{route['api_name']}"
    else:
        path = f"{TDX_API_ROOT}/Schedule/InterCity/{route['api_name']}"
    response = requests.get(path, headers={"Authorization": f"Bearer {token}"}, params={"$format": "JSON"}, timeout=10)
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, list) else []


def _flatten_stop_records(records):
    """Support TDX's route objects with nested Stops and flat stop records."""
    flattened = []
    for parent in records:
        stops = parent.get("Stops") or parent.get("Stop")
        if isinstance(stops, list):
            for stop in stops:
                if isinstance(stop, dict):
                    flattened.append({**parent, **stop, "Direction": stop.get("Direction", parent.get("Direction"))})
        elif isinstance(stops, dict):
            flattened.append({**parent, **stops, "Direction": stops.get("Direction", parent.get("Direction"))})
        else:
            flattened.append(parent)
    return flattened


def _route_text(record):
    return " ".join(str(_localized(record.get(key)) or "") for key in ("RouteName", "SubRouteName", "RouteID", "SubRouteID")).upper()


def _stop_position(item):
    position = item.get("StopPosition") or item.get("Position") or {}
    if isinstance(position, dict):
        lat = position.get("PositionLat", position.get("Lat"))
        lon = position.get("PositionLon", position.get("Lon", position.get("Lng")))
    else:
        lat = lon = None
    try:
        return {"lat": float(lat), "lon": float(lon)} if lat is not None and lon is not None else None
    except (TypeError, ValueError):
        return None


def _planner_route_data(route, token):
    route_records = []
    try:
        route_records = _tdx_route_info(route, token)
    except Exception as exc:
        app.logger.warning("TDX Route %s unavailable: %s", route["code"], exc)
    if route["code"] == "101B" and not route_records:
        try:
            route_records = _tdx_route_info(route, token, kind="InterCity")
        except Exception as exc:
            app.logger.warning("TDX InterCity Route 101B unavailable: %s", exc)
    app.logger.info("TDX diagnostic endpoint=Route route=%s raw_rows=%s identities=%s direction_counts=%s", route["code"], len(route_records), _route_identities(route_records), _direction_counts(route_records))
    raw_records = []
    stops_error = None
    try:
        raw_records = _tdx_stops_of_route(route, token)
    except Exception as exc:
        app.logger.warning("TDX route stops %s unavailable: %s", route["code"], exc)
        stops_error = str(exc)
    if route["code"] == "101B" and not raw_records:
        try:
            raw_records = _tdx_stops_of_route(route, token, kind="InterCity")
        except Exception as exc:
            app.logger.warning("TDX InterCity stop fallback 101B unavailable: %s", exc)
            stops_error = f"{stops_error or ''}; InterCity fallback: {exc}".strip("; ")
    records = _flatten_stop_records(raw_records)
    if route["code"] == "5656A":
        variant_records = [r for r in records if "5656A" in _route_text(r)]
        if variant_records:
            records = variant_records
    elif route["code"] == "5656":
        records = [r for r in records if "5656A" not in _route_text(r)]
    api_direction_counts = {0: 0, 1: 0}
    for record in records:
        try:
            value = int(record.get("Direction", 0))
            if value in api_direction_counts:
                api_direction_counts[value] += 1
        except (TypeError, ValueError):
            pass
    by_direction = {0: [], 1: []}
    for record in records:
        try:
            direction = int(record.get("Direction", 0))
            sequence = int(record.get("StopSequence", 99999))
        except (TypeError, ValueError):
            continue
        if direction not in by_direction:
            continue
        name = _localized(record.get("StopName"))
        position = _stop_position(record)
        by_direction[direction].append({"name": name or "站名未提供", "sequence": sequence,
                                        "position": position, "stop_uid": record.get("StopUID"), "eta": None})
    try:
        eta_records = _tdx_estimated_route(route, token)
    except Exception as exc:
        app.logger.warning("TDX ETA %s unavailable: %s", route["code"], exc)
        eta_records = []
    app.logger.info("TDX diagnostic endpoint=StopOfRoute route=%s raw_rows=%s identities=%s direction_counts=%s", route["code"], len(raw_records), _route_identities(raw_records), _direction_counts(records))
    app.logger.info("TDX diagnostic endpoint=EstimatedTimeOfArrival route=%s raw_rows=%s identities=%s direction_counts=%s", route["code"], len(eta_records), _route_identities(eta_records), _direction_counts(eta_records))
    if route["code"] == "101B" and not eta_records:
        try:
            eta_records = _tdx_estimated_route(route, token, kind="InterCity")
        except Exception as exc:
            app.logger.warning("TDX InterCity ETA fallback 101B unavailable: %s", exc)
    eta_map = {}
    for item in eta_records:
        route_text = _route_text(item)
        if route["code"] == "5656A" and "5656A" not in route_text and any("5656A" in _route_text(r) for r in raw_records):
            continue
        if route["code"] == "5656" and "5656A" in route_text:
            continue
        try:
            eta_direction = int(item.get("Direction", 0))
        except (TypeError, ValueError):
            continue
        key = (item.get("StopUID"), eta_direction)
        eta_map[key] = _arrival_state(item)
    for direction, stops in by_direction.items():
        stops.sort(key=lambda value: value["sequence"])
        if not stops:
            names = route.get("stops", [])
            fallback_names = names if direction == 0 else list(reversed(names))
            stops.extend({"name": name, "sequence": index + 1, "position": None,
                          "stop_uid": None, "eta": "目前無即時預估", "source": "route_catalog"}
                         for index, name in enumerate(fallback_names))
        for stop in stops:
            if stop.get("source") != "route_catalog":
                stop["eta"] = eta_map.get((stop["stop_uid"], direction), "目前無即時預估")
        app.logger.info("TDX diagnostic route=%s direction=%s raw_route_rows=%s api_direction_counts=%s flattened_records=%s rendered_count=%s eta_records=%s stops_error=%s",
                        route["code"], direction, len(raw_records), api_direction_counts, len(records), len(stops), len(eta_records), stops_error)
    schedules = []
    schedule_error = None
    schedule_kind_attempts = [route["kind"]] + (["InterCity"] if route["code"] == "101B" else [])
    schedule_counts = {}
    for schedule_kind in schedule_kind_attempts:
        try:
            schedule_rows = _tdx_schedule(route, token, kind=schedule_kind)
            unfiltered_schedule_count = len(schedule_rows)
            if route["code"] == "5656A":
                matching_variant = [row for row in schedule_rows if "5656A" in _route_text(row)]
                schedule_rows = matching_variant
            elif route["code"] == "5656":
                schedule_rows = [row for row in schedule_rows if "5656A" not in _route_text(row)]
            schedule_counts[schedule_kind] = len(schedule_rows)
            app.logger.info("TDX diagnostic endpoint=Schedule route=%s kind=%s raw_rows=%s selected_rows=%s identities=%s direction_counts=%s",
                            route["code"], schedule_kind, unfiltered_schedule_count, len(schedule_rows), _route_identities(schedule_rows), _direction_counts(schedule_rows))
            if schedule_rows:
                schedules = schedule_rows
                break
        except Exception as exc:
            schedule_counts[schedule_kind] = f"error: {exc}"
            schedule_error = f"{schedule_error or ''}; {schedule_kind}: {exc}".strip("; ")
            app.logger.warning("TDX schedule %s kind=%s unavailable: %s", route["code"], schedule_kind, exc)
    normalized_schedule = _normalize_schedule(schedules)
    return {"code": route["code"], "name": route["name"], "type": "live" if route["code"] in {"5656", "5656A", "5655"} else "schedule",
            "description": route["description"], "url": route["url"], "directions": by_direction,
            "schedule": normalized_schedule, "schedule_rows": len(schedules), "schedule_error": schedule_error,
            "stops_source": "TDX StopOfRoute" if raw_records else "專案既有重點站名備援",
            "diagnostics": {"raw_route_rows": len(raw_records), "api_direction_counts": api_direction_counts,
                            "flattened_records": len(records), "rendered_counts": {key: len(value) for key, value in by_direction.items()},
                            "eta_records": len(eta_records), "stops_error": stops_error,
                            "schedule_rows_by_kind": schedule_counts, "schedule_rows": len(schedules)}}


def _route_identities(rows):
    values = []
    for row in rows[:12]:
        identity = {key: _localized(row.get(key)) for key in ("RouteName", "SubRouteName", "RouteID", "SubRouteID") if row.get(key) is not None}
        if identity and identity not in values:
            values.append(identity)
    return values


def _direction_counts(rows):
    counts = {}
    for row in rows:
        direction = str(row.get("Direction", "missing"))
        counts[direction] = counts.get(direction, 0) + 1
    return counts


def _normalize_schedule(rows):
    trips = {}
    for row in rows:
        try:
            direction = int(row.get("Direction", 0))
            sequence = int(row.get("StopSequence", 99999))
        except (TypeError, ValueError):
            continue
        trip_id = row.get("TripID")
        key = (direction, trip_id)
        trip = trips.setdefault(key, {"direction": direction, "trip_id": trip_id, "stops": [],
                          "days": {day: str(row.get(day, 0)).lower() in {"1", "true", "yes"} for day in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")}})
        trip["stops"].append({"sequence": sequence, "stop_uid": row.get("StopUID"),
                              "station": _localized(row.get("StopName")) or "站名未提供",
                              "arrival_time": row.get("ArrivalTime") or "",
                              "departure_time": row.get("DepartureTime") or ""})
    output = {0: {"weekday": [], "holiday": []}, 1: {"weekday": [], "holiday": []}}
    for (direction, _trip_id), trip in trips.items():
        trip["stops"].sort(key=lambda stop: stop["sequence"])
        origin = next((stop for stop in trip["stops"] if stop["departure_time"]), None)
        if not origin or direction not in output:
            continue
        value = {"time": origin["departure_time"], "station": origin["station"],
                 "trip_id": trip["trip_id"], "stops": trip["stops"]}
        if any(trip["days"][day] for day in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday")):
            output[direction]["weekday"].append(value)
        if trip["days"]["Saturday"] or trip["days"]["Sunday"]:
            output[direction]["holiday"].append(value)
    for direction in output:
        for day_type in output[direction]:
            output[direction][day_type].sort(key=lambda item: item["time"])
    return output


def get_transport_planner(force_refresh=False):
    now = time.monotonic()
    if not force_refresh and _tdx_planner_cache["payload"] is not None and now < _tdx_planner_cache["expires"]:
        return _tdx_planner_cache["payload"]
    try:
        token = _get_tdx_token()
    except Exception as exc:
        app.logger.warning("TDX planner unavailable: %s", exc)
        token = None
    routes = [_planner_route_data(route, token) for route in TDX_ROUTES] if token else [_fallback_planner_route(route) for route in TDX_ROUTES]
    with (BASE_DIR / "data" / "bus_schedules.json").open(encoding="utf-8") as schedule_file:
        schedule_catalog = json.load(schedule_file)
    planner_farms = []
    for farm in load_farms():
        position = None
        if farm.get("latitude") is not None and farm.get("longitude") is not None:
            position = {"lat": float(farm["latitude"]), "lon": float(farm["longitude"])}
        planner_farms.append({"id": farm["id"], "name": farm["name"], "area": farm.get("area"),
                              "open_status": farm.get("open_status"), "position": position,
                              "coordinate_confidence": farm.get("coordinate_confidence"),
                              "coordinate_note": farm.get("coordinate_note")})
    recommendations = _recommend_stops(planner_farms, routes)
    payload = {"updated_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
               "has_tdx": bool(token), "routes": routes,
               "farms": planner_farms,
               "recommendations": recommendations, "static_schedules": schedule_catalog.get("routes", {}),
               "message": "" if token else "本機未設定 TDX 認證；目前顯示專案既有重點站名備援，請用官方查詢確認完整站序與班次。"}
    _tdx_planner_cache.update(payload=payload, expires=now + TDX_CACHE_SECONDS)
    return payload


def _distance_meters(a, b):
    radius = 6371000
    lat1, lat2 = math.radians(a["lat"]), math.radians(b["lat"])
    dlat = lat2 - lat1
    dlon = math.radians(b["lon"] - a["lon"])
    value = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return int(round(radius * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))))


def _recommend_stops(farms, routes):
    results = {}
    for farm in farms:
        farm_position = farm.get("position")
        results[farm["id"]] = {}
        for mode in ("outbound", "return"):
            grouped = {}
            for route in routes:
                direction = PLANNER_DIRECTION_INDEX.get(route["code"], {}).get(mode, 0)
                for stop in route.get("directions", {}).get(direction, []):
                    position = stop.get("position")
                    if not farm_position or not position or stop.get("source") == "route_catalog":
                        continue
                    key = (round(position["lat"], 5), round(position["lon"], 5))
                    candidate = grouped.setdefault(key, {"name": stop["name"], "position": position,
                                                          "distance_m": _distance_meters(farm_position, position),
                                                          "routes": [], "stop_uids": [], "stop_uids_by_route": {}})
                    if route["code"] not in candidate["routes"]:
                        candidate["routes"].append(route["code"])
                    if stop.get("stop_uid"):
                        candidate["stop_uids"].append(stop["stop_uid"])
                        candidate["stop_uids_by_route"][route["code"]] = stop["stop_uid"]
                    candidate.setdefault("etas", {})[route["code"]] = stop.get("eta")
            candidates = list(grouped.values())
            candidates.sort(key=lambda item: item["distance_m"])
            if candidates:
                nearest_distance = candidates[0]["distance_m"]
                near_tie = [item for item in candidates if item["distance_m"] <= nearest_distance + 250]
                near_tie.sort(key=lambda item: (-sum(code in {"5656", "5656A", "5655"} for code in item["routes"]), -len(item["routes"]), item["distance_m"]))
                best = near_tie[0]
                alternatives = sorted((item for item in candidates if item is not best), key=lambda item: item["distance_m"])
                best["distance_label"] = f"直線距離約 {best['distance_m']} 公尺"
                best["alternative"] = alternatives[0] if alternatives else None
                best["reason"] = "距離最近；距離相近時優先可搭路線較多、含即時路線的站點。"
                best["farm_coordinate_confidence"] = farm.get("coordinate_confidence")
                best["farm_coordinate_note"] = farm.get("coordinate_note")
                results[farm["id"]][mode] = best
            else:
                results[farm["id"]][mode] = None
    return results


def _fallback_planner_route(route):
    """Non-empty existing route-catalog stops when TDX credentials or station data are unavailable."""
    names = route.get("stops", [])
    directions = {}
    for direction in (0, 1):
        ordered = names if direction == 0 else list(reversed(names))
        directions[direction] = [{"name": name, "sequence": index + 1, "position": None,
                                  "stop_uid": None, "eta": "目前無即時預估", "source": "route_catalog"}
                                 for index, name in enumerate(ordered)]
    return {"code": route["code"], "name": route["name"],
            "type": "live" if route["code"] in {"5656", "5656A", "5655"} else "schedule",
            "description": route["description"], "url": route["url"], "directions": directions,
            "schedule_rows": [], "schedule_error": "TDX 認證未設定", "stops_source": "專案既有重點站名備援",
            "diagnostics": {"request_attempted": False, "reason": "TDX_CLIENT_ID／TDX_CLIENT_SECRET 未設定", "rendered_counts": {key: len(value) for key, value in directions.items()}}}


def _arrival_state(item):
    stop_status = item.get("StopStatus")
    try:
        stop_status = int(stop_status)
    except (TypeError, ValueError):
        stop_status = None
    if stop_status == 1:
        return "目前無即時到站預估，請參考時刻表"
    if stop_status == 2:
        return "交通管制不停靠"
    if stop_status == 3:
        return "今日末班已過"
    estimate = item.get("EstimateTime")
    if estimate is not None:
        try:
            seconds = max(0, int(estimate))
            if seconds <= 60:
                return "進站中"
            return f"約 {max(1, (seconds + 59) // 60)} 分後進站"
        except (TypeError, ValueError):
            pass
    return "目前無即時預估"


def _route_stops(route, records):
    relevant = []
    for item in records:
        route_label = str(_localized(item.get("RouteName")))
        subroute_label = str(_localized(item.get("SubRouteName")))
        combined_route = f"{route_label} {subroute_label} {item.get('RouteID', '')} {item.get('SubRouteID', '')}".upper()
        if route["code"] == "5656A":
            if "5656A" not in combined_route:
                continue
        elif route["code"] == "5656" and "5656A" in combined_route:
            continue
        stop_name = str(_localized(item.get("StopName")))
        if route["stops"] and not any(keyword in stop_name for keyword in route["stops"]):
            continue
        try:
            direction_number = int(item.get("Direction", 0))
        except (TypeError, ValueError):
            direction_number = 0
        direction = "往程" if direction_number == 0 else "返程" if direction_number == 1 else "環狀／其他方向"
        relevant.append({"stop_name": stop_name or "站名未提供", "direction": direction, "status": _arrival_state(item)})
    return relevant[:8]


def get_tdx_route_status(force_refresh=False):
    now = time.monotonic()
    if not force_refresh and _tdx_routes_cache["payload"] is not None and now < _tdx_routes_cache["expires"]:
        return _tdx_routes_cache["payload"]
    try:
        token = _get_tdx_token()
    except Exception as exc:
        app.logger.warning("TDX authentication unavailable: %s", exc)
        token = None

    output_routes = []
    updated_at = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    for route in TDX_ROUTES:
        route_output = {**route, "stops_live": [], "is_live": False, "message": "即時動態暫不可用，請參考官方路線時刻表。"}
        if token:
            try:
                records = _tdx_estimated_route(route, token)
                stops_live = _route_stops(route, records)
                if route["code"] == "101B" and not stops_live:
                    records = _tdx_estimated_route(route, token, kind="InterCity")
                    stops_live = _route_stops(route, records)
                if stops_live:
                    route_output.update(stops_live=stops_live, is_live=True, message="")
                else:
                    route_output["message"] = "TDX 目前沒有回傳重點站牌到站資料，請查看官方路線時刻表。"
            except Exception as exc:
                app.logger.warning("TDX route %s unavailable: %s", route["code"], exc)
        output_routes.append(route_output)
    payload = {"updated_at": updated_at, "routes": output_routes}
    _tdx_routes_cache.update(payload=payload, expires=now + TDX_CACHE_SECONDS)
    return payload


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/weather")
def weather():
    return render_template("weather.html")


@app.get("/farms")
def farms():
    return render_template("farms.html", farms=load_farms())


@app.get("/guide")
def guide():
    return render_template(
        "guide.html",
        varieties=load_varieties(),
        guide_groups=load_guide_cards(),
    )


@app.get("/traffic")
def traffic():
    schedules_path = BASE_DIR / "data" / "bus_schedules.json"
    with schedules_path.open(encoding="utf-8") as schedule_file:
        schedules = json.load(schedule_file)
    return render_template("traffic.html", route_catalog=TDX_ROUTES, farms=load_farms(), schedules=schedules)


@app.get("/api/farms")
def farms_api():
    return jsonify({"farms": load_farms()})


@app.get("/api/weather")
def weather_api():
    return jsonify(get_weather_forecast())


@app.get("/api/weather/weekly")
def weekly_weather_api():
    data = get_weather_forecast()
    return jsonify({"is_mock": data["is_mock"], "hint": data["hint"], "location": data["location"],
                    "updated_at": data["updated_at"], "forecasts": data.get("week_forecasts", [])})


@app.get("/api/transport/routes")
def transport_routes_api():
    try:
        return jsonify(get_tdx_route_status(force_refresh=request.args.get("refresh") == "1"))
    except Exception as exc:
        app.logger.exception("TDX transport route status failed: %s", exc)
        updated_at = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
        return jsonify({"updated_at": updated_at, "routes": [
            {**route, "stops_live": [], "is_live": False, "message": "即時動態暫不可用，請參考官方路線時刻表。"}
            for route in TDX_ROUTES
        ]})


@app.get("/api/transport/planner")
def transport_planner_api():
    try:
        return jsonify(get_transport_planner(force_refresh=request.args.get("refresh") == "1"))
    except Exception as exc:
        app.logger.exception("TDX planner data unavailable: %s", exc)
        return jsonify({"updated_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
                        "has_tdx": False, "routes": [], "farms": [],
                        "message": "目前無法取得站序或即時資料，請使用各路線官方查詢。"})


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
