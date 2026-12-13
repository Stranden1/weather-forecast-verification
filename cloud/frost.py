"""Frost observations: the answer key.

Same element choices as the local app: air_temperature and wind_speed at the
default offsets/levels, and `sum(precipitation_amount PT1H)` whose referenceTime
is the END of the one-hour interval. Only the main series (timeSeriesId 0) and
values exactly on the hour are kept.
"""
from __future__ import annotations

import math
import time
from datetime import datetime

import requests

from .timeutil import iso, parse

URL = "https://frost.met.no/observations/v0.jsonld"
BASIC = "air_temperature,wind_speed"
PRECIP = "sum(precipitation_amount PT1H)"
RETRY_STATUS = (429, 500, 502, 503, 504)
RETRY_ERRORS = (requests.Timeout, requests.ConnectionError, requests.exceptions.ChunkedEncodingError)


def fetch(sources: list[str], start: datetime, end: datetime, client_id: str,
          elements: str, session: requests.Session | None = None,
          tries: int = 3, wait: float = 3.0) -> list[dict]:
    getter = session.get if session is not None else requests.get
    params = {
        "sources": ",".join(sources),
        "referencetime": f"{iso(start)}/{iso(end)}",
        "elements": elements,
        "timeoffsets": "default",
        "levels": "default",
        "qualities": "0,1,2,3,4",
    }
    for attempt in range(tries):
        last = attempt == tries - 1
        try:
            r = getter(URL, params=params, auth=(client_id, ""), timeout=90)
            if r.status_code == 404:  # Frost answers 404 when nothing matches
                return []
            if r.status_code not in RETRY_STATUS or last:
                if not r.ok:
                    raise RuntimeError(f"Frost {r.status_code}: {r.text[:300]}")
                try:
                    return r.json().get("data", [])
                except ValueError:
                    if last:
                        raise
        except RETRY_ERRORS:
            if last:
                raise
        time.sleep(wait * (attempt + 1))
    return []


def parse_rows(data: list[dict]) -> list[dict]:
    out: dict[tuple[str, str], dict] = {}
    conflicts: set[tuple[str, str, str]] = set()

    def record(key: tuple[str, str], row: dict, field: str, value: float) -> None:
        ckey = (key[0], key[1], field)
        if ckey in conflicts:
            return
        if row[field] is None:
            row[field] = value
        elif not math.isclose(row[field], value, rel_tol=0.0, abs_tol=1e-9):
            # Conflicting values at the same station/time are excluded (SCORING.md).
            row[field] = None
            conflicts.add(ckey)

    for item in data:
        station = str(item.get("sourceId", "")).split(":", 1)[0].upper()
        try:
            t = parse(item["referenceTime"])
        except (KeyError, ValueError):
            continue
        if t.minute or t.second or not station:
            continue
        key = (station, iso(t))
        row = out.setdefault(key, {"station": station, "time": key[1],
                                   "t": None, "w": None, "p": None})
        for obs in item.get("observations", []):
            if obs.get("timeSeriesId") not in (None, 0, "0") or obs.get("value") is None:
                continue
            element, value = obs.get("elementId"), float(obs["value"])
            if not math.isfinite(value):
                continue
            if element == "air_temperature":
                record(key, row, "t", value)
            elif element == "wind_speed" and value >= 0:
                record(key, row, "w", value)
            elif element == PRECIP:
                meta = (obs.get("unit"), obs.get("timeOffset"), obs.get("timeResolution"))
                if meta == ("mm", "PT0H", "PT1H") and value >= 0:
                    record(key, row, "p", value)
    return [r for r in out.values() if any(r[k] is not None for k in "twp")]


def collect(stations: list[dict], start: datetime, end: datetime,
            client_id: str, session: requests.Session | None = None) -> tuple[list[dict], list[str]]:
    if not client_id:
        raise ValueError("FROST_CLIENT_ID is missing")
    session = session or requests.Session()
    ids = [s["station_id"] for s in stations]
    data, errors = [], []
    for i in range(0, len(ids), 25):
        chunk = ids[i:i + 25]
        for elements in (BASIC, PRECIP):
            try:
                data.extend(fetch(chunk, start, end, client_id, elements, session=session))
            except Exception as exc:
                errors.append(f"Frost {chunk[0]}..{chunk[-1]} {elements}: {exc}")
    # Temperature/wind and precipitation arrive in separate responses; parse_rows merges
    # them by (station, time) and drops any conflicting duplicate values.
    return parse_rows(data), errors
