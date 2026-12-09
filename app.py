"""Miaoli Dahu strawberry trip planner — demo Flask application."""
from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

from flask import Flask, jsonify, render_template

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__)


def load_farms():
    with (BASE_DIR / "data" / "farms.json").open(encoding="utf-8") as f:
        return json.load(f)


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
    return render_template("guide.html")


@app.get("/traffic")
def traffic():
    return render_template("traffic.html")


@app.get("/api/farms")
def farms_api():
    return jsonify({"demo": True, "farms": load_farms()})


@app.get("/api/weather")
def weather_api():
    """Return demo weather by default; CWA integration can be added with CWA_API_KEY."""
    return jsonify({
        "source": "seasonal_demo",
        "is_live": False,
        "notice": "示範情境，非即時氣象資料；出發前請查中央氣象署公告。",
        "location": "苗栗縣大湖鄉",
        "updated_at": date.today().isoformat(),
        "current": {"condition": "多雲示範", "temperature_c": 19, "rain_chance": 30, "humidity": 76},
        "week": [
            {"day": "今天", "condition": "多雲", "high": 22, "low": 16, "rain": 30},
            {"day": "週二", "condition": "晴時多雲", "high": 23, "low": 16, "rain": 20},
            {"day": "週三", "condition": "短暫雨", "high": 21, "low": 17, "rain": 50},
            {"day": "週四", "condition": "多雲", "high": 22, "low": 16, "rain": 30},
            {"day": "週五", "condition": "晴時多雲", "high": 24, "low": 16, "rain": 20},
            {"day": "週六", "condition": "局部雨", "high": 22, "low": 17, "rain": 40},
            {"day": "週日", "condition": "多雲", "high": 23, "low": 17, "rain": 30},
        ],
    })


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
