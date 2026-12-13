"""Yr / MET Norway locationforecast collector (the `complete` product).

`complete` adds Yr's own uncertainty: 10th/90th percentiles for temperature and
wind, and min/max/probability for precipitation, so both providers' uncertainty
can be checked against what actually happened.
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta

import requests

from .config import wanted_leads
from .timeutil import hours_between, iso, now_utc, parse

URL = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
RETRY_STATUS = (429, 500, 502, 503, 504)
RETRY_ERRORS = (requests.Timeout, requests.ConnectionError, requests.exceptions.ChunkedEncodingError)


def fetch(lat: float, lon: float, user_agent: str, session: requests.Session,
          response_sink=None, tries: int = 2, wait: float = 2.0) -> dict:
    if not user_agent or "example.com" in user_agent:
        raise ValueError("Set MET_USER_AGENT to an identifying app name and contact e-mail.")
    params = {"lat": round(lat, 4), "lon": round(lon, 4)}
    for attempt in range(tries):
        last = attempt == tries - 1
        started = now_utc() if response_sink else None
        try:
            r = session.get(URL, params=params,
                            headers={"User-Agent": user_agent}, timeout=30)
            if r.status_code not in RETRY_STATUS or last:
                r.raise_for_status()
                received = now_utc() if response_sink else None
                try:
                    payload = r.json()
                except ValueError:
                    if last:
                        raise
                else:
                    if response_sink:
                        response_sink(r, params, started, received)
                    return payload
        except RETRY_ERRORS:
            if last:
                raise
        time.sleep(wait * (attempt + 1))
    raise RuntimeError("Yr fetch exhausted retries")


def in_window(lead: float) -> bool:
    return any(lo <= lead <= hi for _, lo, hi in wanted_leads())


def extract(payload: dict, station: str, fetched: datetime) -> list[dict]:
    """Return pending rows for targets inside a horizon window.

    Instant values (temperature, wind) belong to the step time. Yr's
    `next_1_hours` precipitation covers [time, time+1h) and is keyed by the
    interval END, matching Frost `referenceTime` and WeatherNext `end_time`.
    """
    props = payload["properties"]
    issued = iso(parse(props["meta"]["updated_at"]))
    rows: dict[str, dict] = {}

    def row(target: datetime) -> dict | None:
        lead = hours_between(target, fetched)
        if lead <= 0 or not in_window(lead):
            return None
        key = iso(target)
        return rows.setdefault(key, {
            "provider": "yr", "station": station, "fetched_at": iso(fetched),
            "issued_at": issued, "target": key, "lead_h": round(lead, 3)})

    for step in props["timeseries"]:
        t0 = parse(step["time"])
        inst = step["data"].get("instant", {}).get("details", {})
        r = row(t0)
        if r is not None:
            r["t"] = inst.get("air_temperature")
            r["t_p10"] = inst.get("air_temperature_percentile_10")
            r["t_p90"] = inst.get("air_temperature_percentile_90")
            r["w"] = inst.get("wind_speed")
            r["w_p10"] = inst.get("wind_speed_percentile_10")
            r["w_p90"] = inst.get("wind_speed_percentile_90")
        nxt = step["data"].get("next_1_hours", {}).get("details")
        if nxt:
            r = row(t0 + timedelta(hours=1))
            if r is not None:
                r["p"] = nxt.get("precipitation_amount")
                r["p_min"] = nxt.get("precipitation_amount_min")
                r["p_max"] = nxt.get("precipitation_amount_max")
                r["p_prob"] = nxt.get("probability_of_precipitation")
    return list(rows.values())


def collect(stations: list[dict], user_agent: str, fetched: datetime,
            pause: float = 0.12, raw_sink=None,
            archive_errors: list[str] | None = None) -> tuple[list[dict], list[str]]:
    """Collect the existing scored windows, optionally observing the same response.

    The raw hook runs before extract() and makes no extra requests. Its failures
    are separate from Yr errors and cannot prevent normal row extraction.
    """
    session = requests.Session()
    out, errors = [], []
    for i, s in enumerate(stations):
        def response_sink(response, params, started, received):
            try:
                raw_sink(s, response.content, {"endpoint": URL, "query": params,
                         "request_started_at": iso(started), "response_received_at": iso(received),
                         "status": response.status_code,
                         "headers": {k.lower(): v for k, v in response.headers.items()
                                     if k.lower() in ("date", "expires", "last-modified", "etag", "content-type")}})
            except Exception:
                if archive_errors is not None:
                    archive_errors.append("Yr archive: response hook failed")
        try:
            if raw_sink:
                payload = fetch(s["latitude"], s["longitude"], user_agent, session, response_sink)
            else:
                payload = fetch(s["latitude"], s["longitude"], user_agent, session)
            out.extend(extract(payload, s["station_id"], fetched))
        except Exception as exc:  # one bad station must not stop the run
            errors.append(f"Yr {s['station_id']}: {exc}")
        if i < len(stations) - 1:
            time.sleep(pause)  # be polite to api.met.no
    return out, errors
