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
CWA_WEEK_DATA_ID = "F-D0047-015"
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


@app.get("/api/weather/weekly")
def weekly_weather_api():
    data = get_weather_forecast()
    return jsonify({"is_mock": data["is_mock"], "hint": data["hint"], "location": data["location"],
                    "updated_at": data["updated_at"], "forecasts": data.get("week_forecasts", [])})


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
