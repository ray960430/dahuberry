"""Miaoli Dahu strawberry trip planner."""
from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path

from flask import Flask, jsonify, render_template
import requests

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__)
CWA_DATA_ID = "F-D0047-013"
CWA_ENDPOINT = f"https://opendata.cwa.gov.tw/api/v1/rest/datastore/{CWA_DATA_ID}"
WEATHER_CACHE_SECONDS = 30 * 60
_weather_cache = {"expires": 0, "payload": None}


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
        {"time": (now + timedelta(hours=3 * i)).strftime("%m/%d %H:%M"), "weather": ["多雲時晴", "晴時多雲", "短暫陣雨", "多雲"][(i // 2) % 4], "temperature": 20 + (i % 5), "rain_probability": 20 if i % 3 else 50}
        for i in range(8)
    ]
    return {"is_mock": True, "hint": reason, "location": "苗栗縣大湖鄉", "updated_at": now.isoformat(timespec="minutes"), "forecasts": forecasts}


def _field(obj, upper_name, lower_name=None, default=None):
    """Read CWA fields across the old lower-case and newer upper-case JSON shapes."""
    if not isinstance(obj, dict):
        return default
    lower_name = lower_name or upper_name[:1].lower() + upper_name[1:]
    return obj.get(upper_name, obj.get(lower_name, default))


def _element_value(element, index, value_names=()):
    times = _field(element, "Time", "time", []) if element else []
    if not times:
        return None
    item = times[min(index, len(times) - 1)]
    values = _field(item, "ElementValue", "elementValue", [])
    if not values:
        return None
    value = _field(values[0], "Value", "value")
    if value not in (None, ""):
        return value
    for name in value_names:
        value = _field(values[0], name)
        if value not in (None, ""):
            return value
    return None


def _fetch_cwa_weather(api_key):
    response = requests.get(CWA_ENDPOINT, params={"Authorization": api_key, "format": "JSON", "LocationName": "大湖鄉"}, timeout=8)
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
    elements = {
        _field(item, "ElementName", "elementName"): item
        for item in weather_elements or []
        if isinstance(item, dict)
    }
    wx = elements.get("Wx") or elements.get("天氣現象")
    temp = elements.get("T") or elements.get("溫度")
    pop = (elements.get("PoP3h") or elements.get("PoP6h") or elements.get("PoP")
           or elements.get("3小時降雨機率") or elements.get("6小時降雨機率") or elements.get("降雨機率"))
    wx_times = _field(wx, "Time", "time", []) if wx else []
    if not wx_times:
        raise ValueError("預報資料沒有天氣時段")
    forecasts = []
    for index, item in enumerate(wx_times[:8]):
        phenomenon = _element_value(wx, index, ("Weather", "WeatherDescription", "天氣現象")) or "資料未提供"
        start_time = _field(item, "StartTime", "startTime", "近期")
        end_time = _field(item, "EndTime", "endTime")
        display_time = str(start_time).replace("T", " ")[:16]
        if end_time and end_time != start_time:
            display_time += f"–{str(end_time).replace('T', ' ')[11:16]}"
        forecasts.append({"time": display_time, "weather": phenomenon,
                          "temperature": _element_value(temp, index, ("Temperature", "溫度")),
                          "rain_probability": _element_value(pop, index, ("ProbabilityOfPrecipitation", "降雨機率"))})
    now = datetime.now(timezone(timedelta(hours=8)))
    return {"is_mock": False, "hint": "", "location": "苗栗縣大湖鄉", "updated_at": now.isoformat(timespec="minutes"), "forecasts": forecasts}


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
    return render_template("traffic.html")


@app.get("/api/farms")
def farms_api():
    return jsonify({"farms": load_farms()})


@app.get("/api/weather")
def weather_api():
    return jsonify(get_weather_forecast())


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
