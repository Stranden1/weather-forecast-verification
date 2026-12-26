"""Daily private copy of long-range forecasts (PLAN_LONG_RANGE.md, stage 1).

    python -m cloud.longrange

Saves two untouched forecasts for the active stations, so they can be scored later:
  met   MET Norway's 21-day forecast (`subseasonal/1.0`), one response per station
  ec46  ECMWF's 46-day ensemble via Open-Meteo, one response for all stations

Separate from the main pipeline: own workflow, and no use of State, history/, scoring or
the page. Off unless WX_LONGRANGE_ENABLED=1.

Files are encrypted with WX_STATE_KEY and written once, to the `longrange` branch of the
private archive repository. The Yr archive pushes to `main` there several times a day; a
separate branch means neither push can make the other fail.

    forecast/longrange/v1/policy...                first day (nothing earlier counts as missing)
    forecast/longrange/v1/YYYY/MM/DD/network...    stations expected that UTC day
    forecast/longrange/v1/YYYY/MM/DD/met-1...      first run; met-2 holds only stations it missed
    forecast/longrange/v1/YYYY/MM/DD/ec46-1...
    forecast/longrange/v1/YYYY/MM/DD/day...        written the next day: complete/partial/missing

Environment: WX_LONGRANGE_ENABLED, WX_YR_ARCHIVE_REPO, WX_YR_ARCHIVE_TOKEN, WX_STATE_KEY,
MET_USER_AGENT.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import tempfile
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import requests

from .archive import SAFE_HEADERS, SCHEMA, SUFFIX, network, read_object, write_object
from .archive_storage import GitStore
from .config import load_stations
from .openmeteo import USER_AGENT, elevation_param
from .store import _fernet
from .timeutil import iso, now_utc

POLICY_VERSION = "longrange-daily-v1"
ROOT_PATH = Path("forecast/longrange/v1")
BRANCH = "longrange"
SOURCES = ("met", "ec46")

MET_URL = "https://api.met.no/weatherapi/subseasonal/1.0/complete"
EC46_URL = "https://seasonal-api.open-meteo.com/v1/seasonal"
EC46_META_URL = "https://seasonal-api.open-meteo.com/data/ecmwf_ec46/static/meta.json"
# Named explicitly: without `models`, Open-Meteo fills gaps with the monthly SEAS5 model.
EC46_MODEL = "ecmwf_ec46"
EC46_DAYS = 46
RETRY_STATUS = (429, 500, 502, 503, 504)
RETRY_ERRORS = (requests.Timeout, requests.ConnectionError, requests.exceptions.ChunkedEncodingError)


# --- fetching ---------------------------------------------------------------------------

def get(session, url: str, params: dict | None = None, user_agent: str = USER_AGENT,
        tries: int = 3, wait: float = 5.0) -> tuple[object, dict]:
    """GET with a short back-off. Returns the parsed JSON and a record with the exact text."""
    for attempt in range(tries):
        last = attempt == tries - 1
        started = now_utc()
        try:
            r = session.get(url, params=params, headers={"User-Agent": user_agent}, timeout=60)
            if r.status_code not in RETRY_STATUS or last:
                r.raise_for_status()
                received = now_utc()
                try:
                    text = r.content.decode("utf-8")
                    payload = json.loads(text)
                except ValueError:  # cut-off or empty body
                    if last:
                        raise
                else:
                    return payload, {
                        "endpoint": url, "query": params or {}, "status": r.status_code,
                        "request_started_at": iso(started), "response_received_at": iso(received),
                        "headers": {k.lower(): v for k, v in r.headers.items() if k.lower() in SAFE_HEADERS},
                        "response_json": text}
        except RETRY_ERRORS:
            if last:
                raise
        time.sleep(wait * (attempt + 1))
    raise RuntimeError("Long-range fetch exhausted retries")


def fetch_met(stations: list[dict], user_agent: str, session=None,
              pause: float = 0.25) -> tuple[list[dict], list[str]]:
    if not user_agent or "example.com" in user_agent:
        raise ValueError("Set MET_USER_AGENT to an identifying app name and contact e-mail.")
    session = session or requests.Session()
    out, errors = [], []
    for i, s in enumerate(stations):
        sid = s["station_id"]
        try:
            payload, record = get(session, MET_URL, {"lat": round(s["latitude"], 4),
                                                     "lon": round(s["longitude"], 4)}, user_agent)
            if not payload["properties"]["timeseries"]:
                raise ValueError("no forecast days")
            out.append({"station_ids": [sid], **record})
        except Exception as exc:  # one bad station must not stop the others
            errors.append(f"met {sid}: {type(exc).__name__}")
        if i < len(stations) - 1:
            time.sleep(pause)  # MET asks for evenly spread traffic, below 20 requests/s
    return out, errors


def ec46_run(session) -> dict | None:
    """Which model run Open-Meteo is serving. Informative; never blocks the forecast."""
    try:
        meta, _ = get(session, EC46_META_URL, tries=2)
        return {k: int(meta[k]) for k in ("last_run_initialisation_time", "last_run_availability_time")}
    except Exception:
        return None


def fetch_ec46(stations: list[dict], session=None) -> tuple[list[dict], list[str]]:
    session = session or requests.Session()
    params = {
        "latitude": ",".join(f"{s['latitude']:.4f}" for s in stations),
        "longitude": ",".join(f"{s['longitude']:.4f}" for s in stations),
        "elevation": elevation_param(stations),
        "daily": "temperature_2m_mean",  # all 51 members
        "weekly": "temperature_2m_mean,temperature_2m_anomaly",
        "models": EC46_MODEL, "forecast_days": EC46_DAYS, "timezone": "GMT",
    }
    before = ec46_run(session)
    try:
        payload, record = get(session, EC46_URL, params)
        places = payload if isinstance(payload, list) else [payload]
        if len(places) != len(stations):
            raise ValueError("unexpected number of locations")
        for place in places:  # keep unusual data, but not an answer without any forecast
            if all(v is None for v in place["daily"]["temperature_2m_mean"]):
                raise ValueError("no forecast values")
    except Exception as exc:
        return [], [f"ec46: {type(exc).__name__}"]
    # The run can change between the calls, so both sides of the request are recorded.
    return [{"station_ids": [s["station_id"] for s in stations],
             "run_before": before, "run_after": ec46_run(session), **record}], []


# --- write-once files -------------------------------------------------------------------

def day_dir(root: Path, day: date) -> Path:
    return Path(root) / f"{day:%Y/%m/%d}"


def parts(root: Path, day: date, source: str) -> list[tuple[Path, dict]]:
    """Saved files for one source and day, in the order they were written."""
    out = []
    for n in range(1, 1000):
        path = day_dir(root, day) / f"{source}-{n}{SUFFIX}"
        if not path.exists():
            break
        obj = read_object(path)
        if (obj.get("source"), obj.get("day"), obj.get("part")) != (source, day.isoformat(), n):
            raise ValueError("Long-range object identity mismatch")
        out.append((path, obj))
    return out


def saved_ids(found: list[tuple[Path, dict]]) -> set[str]:
    return {sid for _, obj in found for r in obj["responses"] for sid in r["station_ids"]}


def first_day(root: Path, today: date) -> date:
    path = Path(root) / ("policy" + SUFFIX)
    if not path.exists():
        write_object(path, {"schema_version": SCHEMA, "policy_version": POLICY_VERSION,
                            "start_date": today.isoformat(), "key_reference": "WX_STATE_KEY"})
    return date.fromisoformat(read_object(path)["start_date"])


def expected_stations(root: Path, day: date, stations: list[dict]) -> list[dict]:
    """The day's first run fixes its stations; a change in config counts from the next day."""
    path = day_dir(root, day) / ("network" + SUFFIX)
    if not path.exists():
        write_object(path, {"schema_version": SCHEMA, "policy_version": POLICY_VERSION,
                            "day": day.isoformat(), "stations": stations})
    return read_object(path)["stations"]


def close_days(root: Path, today: date, stations: list[dict], at: datetime) -> list[str]:
    """Record how each finished day ended. Returns the newly closed days with gaps."""
    incomplete = []
    day = first_day(root, today)
    while day < today:
        path = day_dir(root, day) / ("day" + SUFFIX)
        if not path.exists():
            known = (day_dir(root, day) / ("network" + SUFFIX)).exists()
            expected = expected_stations(root, day, stations) if known else stations
            sources = {}
            for source in SOURCES:
                found = parts(root, day, source)
                missing = sorted({s["station_id"] for s in expected} - saved_ids(found))
                sources[source] = {
                    "status": "complete" if not missing else "partial" if found else "missing",
                    "missing_station_ids": missing,
                    "objects": [{"object": p.relative_to(root).as_posix(),
                                 "sha256": hashlib.sha256(p.read_bytes()).hexdigest()} for p, _ in found]}
            write_object(path, {"schema_version": SCHEMA, "policy_version": POLICY_VERSION,
                                "day": day.isoformat(), "recorded_at": iso(at), "stations": expected,
                                "network_known_that_day": known, "sources": sources})
            if any(s["status"] != "complete" for s in sources.values()):
                incomplete.append(day.isoformat())
        day += timedelta(days=1)
    return incomplete


def save_day(root: Path, stations: list[dict], at: datetime, fetchers: dict,
             revision: str | None = None, job_id: str | None = None) -> dict:
    """Close earlier days, then save what today still lacks. Saved stations are never refetched."""
    root, stations = Path(root), network(stations)
    today = date.fromisoformat(iso(at)[:10])
    summary = {"day": today.isoformat(), "incomplete_days": close_days(root, today, stations, at),
               "sources": {}, "errors": []}
    expected = expected_stations(root, today, stations)
    for source in SOURCES:
        found = parts(root, today, source)
        have = saved_ids(found)
        lacking = [s for s in expected if s["station_id"] not in have]
        responses = []
        if lacking:
            try:
                responses, errors = fetchers[source](lacking)
                summary["errors"] += errors
            except Exception as exc:  # one source must not stop the other
                summary["errors"].append(f"{source}: {type(exc).__name__}")
            on_time = [r for r in responses if r["response_received_at"][:10] == today.isoformat()]
            if len(on_time) < len(responses):
                summary["errors"].append(f"{source}: answers after midnight UTC were not saved")
            responses = on_time
        if responses:
            write_object(day_dir(root, today) / f"{source}-{len(found) + 1}{SUFFIX}", {
                "schema_version": SCHEMA, "policy_version": POLICY_VERSION, "source": source,
                "day": today.isoformat(), "part": len(found) + 1, "collection_started_at": iso(at),
                "collector_revision": revision, "job_id": job_id, "responses": responses})
        new = {sid for r in responses for sid in r["station_ids"]}
        summary["sources"][source] = {"new": len(new), "saved": len(have | new), "expected": len(expected)}
    return summary


# --- private repository -----------------------------------------------------------------

class LongRangeStore(GitStore):
    """GitStore on its own branch, which the first publication creates."""

    def __init__(self, remote: str, token: str = ""):
        self.temporary = tempfile.TemporaryDirectory(prefix="wx-longrange-")
        base = Path(self.temporary.name)
        self.repo = base / "repo"
        self.token = token
        try:
            self.new = not self.git(base, "ls-remote", "--heads", "--", remote, "refs/heads/" + BRANCH).strip()
            if self.new:
                self.git(base, "init", "--initial-branch", BRANCH, str(self.repo))
                self.git(self.repo, "remote", "add", "origin", remote)
            else:
                self.git(base, "clone", "--depth", "1", "--single-branch", "--branch", BRANCH,
                         "--", remote, str(self.repo))
            self.git(self.repo, "config", "user.name", "weather-bot")
            self.git(self.repo, "config", "user.email", "weather-bot@users.noreply.github.com")
        except Exception:
            self.close()
            raise

    @property
    def root(self) -> Path:
        return self.repo / ROOT_PATH

    def git(self, repo: Path, *args: str):
        try:
            return super().git(repo, *args)
        except RuntimeError as exc:
            raise RuntimeError(str(exc).replace("Yr archive", "Long-range archive")) from None

    def publish(self) -> bool:
        """Only add new encrypted files; confirm exact bytes after a normal push."""
        folder = ROOT_PATH.as_posix()
        if not self.root.exists():
            return False
        if not self.new and self.git(self.repo, "diff", "--name-only", "HEAD", "--", folder):
            raise RuntimeError("Long-range archive: existing files changed")
        self.git(self.repo, "add", "--", folder)
        staged = self.git(self.repo, "diff", "--cached", "--name-status").decode().splitlines()
        if not staged:
            return False
        expected = {}
        for row in staged:
            mode, name = row.split("\t", 1)
            if mode != "A" or not name.startswith(folder + "/") or not name.endswith(SUFFIX):
                raise RuntimeError("Long-range archive: refusing non-additive publication")
            read_object(self.repo / name)  # refuses plaintext, unknown schema and a wrong key
            expected[name] = (self.repo / name).read_bytes()
        self.git(self.repo, "commit", "-m", "Retain encrypted long-range forecasts")
        self.git(self.repo, "push", "origin", "HEAD:refs/heads/" + BRANCH)
        self.git(self.repo, "fetch", "origin", f"+refs/heads/{BRANCH}:refs/remotes/origin/{BRANCH}")
        for name, content in expected.items():
            if self.git(self.repo, "show", f"origin/{BRANCH}:{name}") != content:
                raise RuntimeError("Long-range archive: remote readback mismatch")
        self.new = False
        return True


def open_store() -> LongRangeStore:
    """The same destination checks as the Yr archive (archive_storage.from_env)."""
    repo = os.getenv("WX_YR_ARCHIVE_REPO", "")
    token = os.getenv("WX_YR_ARCHIVE_TOKEN", "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo) or not token:
        raise ValueError("Long-range archive: private repository and credential required")
    if repo.casefold() == os.getenv("GITHUB_REPOSITORY", "Stranden1/weather-forecast-verification").casefold():
        raise ValueError("Long-range archive: repository must differ from the public project")
    _fernet(required=True)
    r = requests.get("https://api.github.com/repos/" + repo,
                     headers={"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json"},
                     timeout=20, allow_redirects=False)
    if r.status_code != 200:
        raise RuntimeError("Long-range archive: private repository verification failed")
    info = r.json()
    if (info.get("private") is not True or info.get("archived")
            or info.get("full_name", "").casefold() != repo.casefold()):
        raise ValueError("Long-range archive: destination is not the configured private repository")
    return LongRangeStore("https://github.com/" + repo + ".git", token)


def main() -> int:
    """Fails for a storage problem or a finished day with gaps, not while retries remain today."""
    if os.getenv("WX_LONGRANGE_ENABLED", "0") != "1":
        print("long-range: off")
        return 0
    user_agent = os.getenv("MET_USER_AGENT", "")
    store = open_store()
    try:
        summary = save_day(store.root, load_stations(), now_utc(),
                           {"met": lambda s: fetch_met(s, user_agent), "ec46": fetch_ec46},
                           revision=os.getenv("GITHUB_SHA") or None, job_id=os.getenv("GITHUB_RUN_ID") or None)
        published = store.publish()
    finally:
        store.close()
    print(f"long-range {summary['day']}: " + ("archive updated" if published else "nothing new"))
    for name, s in summary["sources"].items():
        print(f"  {name}: {s['saved']}/{s['expected']} stations ({s['new']} new)")
    for e in summary["errors"][:20]:
        print("  !", e)
    if summary["incomplete_days"]:
        print("  finished days with gaps:", ", ".join(summary["incomplete_days"]))
    return int(bool(summary["incomplete_days"]))


if __name__ == "__main__":
    sys.exit(main())
