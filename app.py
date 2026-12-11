"""Miaoli Dahu strawberry trip planner."""
from __future__ import annotations

import json
import os
from pathlib import Path

from flask import Flask, jsonify, render_template

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__)


def load_farms():
    with (BASE_DIR / "data" / "farms.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_varieties():
    with (BASE_DIR / "data" / "varieties.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_guide_cards():
    with (BASE_DIR / "data" / "guide_cards.json").open(encoding="utf-8") as f:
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


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
