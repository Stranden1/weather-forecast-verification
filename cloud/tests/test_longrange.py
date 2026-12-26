"""Long-range storage (PLAN_LONG_RANGE.md, stage 1). No network; temporary keys and local Git only."""
from __future__ import annotations

import io
import json
import os
import re
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

import requests

from cloud import longrange as lr
from cloud.archive import SUFFIX, network, read_object
from cloud.archive_storage import GitStore
from cloud.tests.crypto_fixture import test_key
from cloud.timeutil import iso

ROOT = Path(__file__).resolve().parents[2]
NOW = datetime(2027, 1, 10, 5, 41, tzinfo=timezone.utc)
STATIONS = [{"station_id": "SN2", "latitude": 60.5, "longitude": 5.25, "elevation_m": None, "name": "B"},
            {"station_id": "SN1", "latitude": 59.91234, "longitude": 10.71234, "elevation_m": 94, "name": "A"}]
MET_BODY = '{"properties": {"meta": {"updated_at": "2027-01-10T05:00:00Z"}, "timeseries": [{"time": "2027-01-11T00:00:00Z", "x": 1.50}]}}'
PLACE = {"daily": {"time": ["2027-01-10"], "temperature_2m_mean": [1.0], "temperature_2m_mean_member01": [2.0]},
         "weekly": {"time": ["2027-01-04"], "temperature_2m_anomaly": [0.3]}}
META = {"last_run_initialisation_time": 1799452800, "last_run_availability_time": 1799528400, "crs_wkt": "x"}


def response(body: str, status: int = 200) -> requests.Response:
    r = requests.Response()
    r.status_code = status
    r._content = body.encode()
    r.headers.update({"Content-Type": "application/json", "Set-Cookie": "secret-cookie"})
    return r


def answers(at: datetime = NOW, fail: tuple = ()):
    """A fetcher that answers for every station except those in `fail`."""
    def fetch(stations):
        got = [s["station_id"] for s in stations if s["station_id"] not in fail]
        return ([{"station_ids": [sid], "response_received_at": iso(at), "response_json": f'"{sid} {iso(at)}"'}
                 for sid in got], [f"met {sid}: Timeout" for sid in fail])
    return Mock(side_effect=fetch)


class FetchTest(unittest.TestCase):
    def setUp(self):
        for p in (patch("cloud.longrange.time.sleep"), patch("cloud.longrange.now_utc", return_value=NOW)):
            p.start(); self.addCleanup(p.stop)
        self.stations = network(STATIONS)

    def test_met_keeps_the_exact_text_and_no_private_headers(self):
        session = Mock(); session.get.return_value = response(MET_BODY)
        got, errors = lr.fetch_met(self.stations, "Fixture/1.0 contact@invalid.test", session)
        self.assertEqual(errors, [])
        self.assertEqual([r["station_ids"] for r in got], [["SN1"], ["SN2"]])
        self.assertEqual(got[0]["response_json"], MET_BODY)
        self.assertEqual(got[0]["query"], {"lat": 59.9123, "lon": 10.7123})
        self.assertNotIn("secret-cookie", json.dumps(got))
        self.assertNotIn("contact@invalid.test", json.dumps(got))

    def test_met_needs_an_identifying_user_agent(self):
        with self.assertRaises(ValueError):
            lr.fetch_met(self.stations, "", Mock())

    def test_one_bad_met_station_does_not_stop_the_other(self):
        session = Mock(); session.get.side_effect = [response("{}", 404), response(MET_BODY)]
        got, errors = lr.fetch_met(self.stations, "Fixture/1.0 contact@invalid.test", session)
        self.assertEqual([r["station_ids"] for r in got], [["SN2"]])
        self.assertEqual(errors, ["met SN1: HTTPError"])

    def test_temporary_errors_and_cut_off_answers_are_retried(self):
        session = Mock(); session.get.side_effect = [response("busy", 503), response('{"cut'), response(MET_BODY)]
        _, record = lr.get(session, "https://invalid.test")
        self.assertEqual(record["response_json"], MET_BODY)
        self.assertEqual(session.get.call_count, 3)
        session = Mock(); session.get.side_effect = requests.Timeout
        with self.assertRaises(requests.Timeout):
            lr.get(session, "https://invalid.test")
        self.assertEqual(session.get.call_count, 3)

    def test_ec46_asks_for_that_model_by_name_and_records_the_run(self):
        session = Mock()
        session.get.side_effect = [response(json.dumps(META)), response(json.dumps([PLACE, PLACE])), response(json.dumps(META))]
        got, errors = lr.fetch_ec46(self.stations, session)
        self.assertEqual(errors, [])
        self.assertEqual(got[0]["station_ids"], ["SN1", "SN2"])
        self.assertEqual(got[0]["query"]["models"], "ecmwf_ec46")
        self.assertEqual(got[0]["query"]["elevation"], "94,nan")
        self.assertEqual(got[0]["run_before"], {k: META[k] for k in list(META)[:2]})
        self.assertEqual(got[0]["run_after"], got[0]["run_before"])

    def test_ec46_is_saved_without_run_information_but_not_without_all_stations(self):
        session = Mock(); session.get.side_effect = [response("{}"), response(json.dumps([PLACE, PLACE])), response("{}")]
        got, _ = lr.fetch_ec46(self.stations, session)
        self.assertIsNone(got[0]["run_before"])
        session = Mock(); session.get.side_effect = [response("{}"), response(json.dumps([PLACE]))]
        self.assertEqual(lr.fetch_ec46(self.stations, session), ([], ["ec46: ValueError"]))
        empty = {"daily": {"temperature_2m_mean": [None]}}
        session = Mock(); session.get.side_effect = [response("{}"), response(json.dumps([PLACE, empty]))]
        self.assertEqual(lr.fetch_ec46(self.stations, session), ([], ["ec46: ValueError"]))


class SaveDayTest(unittest.TestCase):
    def setUp(self):
        key = test_key(); key.start(); self.addCleanup(key.stop)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "archive"

    def save(self, at=NOW, stations=STATIONS, **fetchers):
        return lr.save_day(self.root, stations, at, {"met": answers(at), "ec46": answers(at), **fetchers})

    def day_record(self, day: date) -> dict:
        return read_object(lr.day_dir(self.root, day) / ("day" + SUFFIX))

    def test_a_complete_day_is_not_fetched_again_and_closes_complete(self):
        first = self.save()
        self.assertEqual(first["sources"]["met"], {"new": 2, "saved": 2, "expected": 2})
        before = {p: p.read_bytes() for p in self.root.rglob("*" + SUFFIX)}
        met, ec46 = answers(), answers()
        again = self.save(NOW + timedelta(hours=4), met=met, ec46=ec46)
        met.assert_not_called(); ec46.assert_not_called()
        self.assertEqual(again["sources"]["met"]["new"], 0)
        self.assertEqual({p: p.read_bytes() for p in self.root.rglob("*" + SUFFIX)}, before)
        self.assertEqual(self.save(NOW + timedelta(days=1))["incomplete_days"], [])
        record = self.day_record(NOW.date())
        self.assertEqual({s["status"] for s in record["sources"].values()}, {"complete"})
        self.assertEqual(len(record["sources"]["met"]["objects"]), 1)

    def test_a_later_run_fetches_only_what_is_missing(self):
        self.save(met=answers(fail=("SN2",)))
        retry = answers(NOW + timedelta(hours=4))
        got = self.save(NOW + timedelta(hours=4), met=retry)
        self.assertEqual([s["station_id"] for s in retry.call_args.args[0]], ["SN2"])
        self.assertEqual(got["sources"]["met"], {"new": 1, "saved": 2, "expected": 2})
        found = lr.parts(self.root, NOW.date(), "met")
        self.assertEqual([[r["station_ids"] for r in obj["responses"]] for _, obj in found], [[["SN1"]], [["SN2"]]])

    def test_one_failing_source_does_not_stop_the_other(self):
        got = self.save(met=Mock(side_effect=RuntimeError("private detail")))
        self.assertEqual(got["sources"]["met"]["saved"], 0)
        self.assertEqual(got["sources"]["ec46"]["saved"], 2)
        self.assertEqual(got["errors"], ["met: RuntimeError"])

    def test_gaps_and_whole_missing_days_are_recorded_once(self):
        self.save(met=answers(fail=("SN2",)), ec46=Mock(side_effect=RuntimeError))
        got = self.save(NOW + timedelta(days=2))
        self.assertEqual(got["incomplete_days"], ["2027-01-10", "2027-01-11"])
        first, second = self.day_record(date(2027, 1, 10)), self.day_record(date(2027, 1, 11))
        self.assertEqual(first["sources"]["met"]["status"], "partial")
        self.assertEqual(first["sources"]["met"]["missing_station_ids"], ["SN2"])
        self.assertEqual(first["sources"]["ec46"]["status"], "missing")
        self.assertTrue(first["network_known_that_day"])
        self.assertFalse(second["network_known_that_day"])
        self.assertEqual(self.save(NOW + timedelta(days=2, hours=4))["incomplete_days"], [])

    def test_days_before_the_first_run_are_never_called_missing(self):
        self.assertEqual(self.save()["incomplete_days"], [])
        self.assertEqual(lr.first_day(self.root, date(2027, 3, 1)), NOW.date())

    def test_a_station_change_counts_from_the_next_day(self):
        self.save(met=answers(fail=("SN1", "SN2")))
        new = STATIONS + [{"station_id": "SN3", "latitude": 70, "longitude": 25, "elevation_m": 5}]
        self.assertEqual(self.save(NOW + timedelta(hours=4), stations=new)["sources"]["met"]["expected"], 2)
        self.assertEqual(self.save(NOW + timedelta(days=1), stations=new)["sources"]["met"]["expected"], 3)

    def test_an_answer_after_midnight_is_not_filed_under_the_day_before(self):
        got = self.save(met=answers(NOW + timedelta(days=1)))
        self.assertEqual(got["sources"]["met"]["saved"], 0)
        self.assertIn("after midnight", got["errors"][0])

    def test_files_are_encrypted_and_need_the_key(self):
        self.save()
        for path in self.root.rglob("*"):
            if path.is_file():
                self.assertTrue(path.name.endswith(SUFFIX))
                self.assertNotIn(b"SN1", path.read_bytes())
        other = test_key(); other.start(); self.addCleanup(other.stop)
        with self.assertRaises(Exception):
            lr.parts(self.root, NOW.date(), "met")


class StoreTest(unittest.TestCase):
    """Against a local bare repository that already has the Yr archive's `main`."""

    def setUp(self):
        key = test_key(); key.start(); self.addCleanup(key.stop)
        env = patch.dict(os.environ, {"GH_TOKEN": "", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"})
        env.start(); self.addCleanup(env.stop)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.remote = self.base / "archive.git"
        self.seed = self.base / "seed"
        self.git("init", "--bare", "--initial-branch=main", str(self.remote))
        self.git("clone", str(self.remote), str(self.seed))
        self.git("-C", str(self.seed), "config", "user.name", "fixture")
        self.git("-C", str(self.seed), "config", "user.email", "fixture@invalid.test")
        self.commit_main("one")

    def git(self, *args) -> str:
        return subprocess.run(["git", *args], cwd=self.base, check=True, capture_output=True).stdout.decode()

    def commit_main(self, text: str) -> None:
        (self.seed / "README.md").write_text(text)
        self.git("-C", str(self.seed), "add", "README.md")
        self.git("-C", str(self.seed), "commit", "-m", text)
        self.git("-C", str(self.seed), "push", "origin", "HEAD:refs/heads/main")

    def head(self, branch: str) -> str:
        return self.git("--git-dir", str(self.remote), "rev-parse", "refs/heads/" + branch)

    def store(self) -> lr.LongRangeStore:
        store = lr.LongRangeStore(str(self.remote)); self.addCleanup(store.close)
        return store

    def save(self, store, at=NOW):
        return lr.save_day(store.root, STATIONS, at, {"met": answers(at), "ec46": answers(at)})

    def test_first_run_creates_its_own_branch_and_leaves_main_alone(self):
        main = self.head("main")
        store = self.store()
        self.assertTrue(store.new)
        self.save(store)
        self.assertTrue(store.publish())
        self.assertFalse(store.publish())  # nothing new
        self.assertEqual(self.head("main"), main)
        names = self.git("--git-dir", str(self.remote), "ls-tree", "-r", "--name-only", lr.BRANCH).splitlines()
        self.assertTrue(names)
        self.assertTrue(all(n.startswith("forecast/longrange/v1/") and n.endswith(SUFFIX) for n in names))

    def test_the_next_run_reads_what_was_saved_and_adds_to_it(self):
        first = self.store(); self.save(first); first.publish()
        second = self.store()
        self.assertFalse(second.new)
        self.assertEqual(self.save(second, NOW + timedelta(hours=4))["sources"]["met"]["new"], 0)
        self.assertFalse(second.publish())
        third = self.store()
        self.assertEqual(self.save(third, NOW + timedelta(days=1))["incomplete_days"], [])
        self.assertTrue(third.publish())
        self.assertEqual(self.git("--git-dir", str(self.remote), "rev-list", "--count", lr.BRANCH).strip(), "2")

    def test_neither_archive_can_block_the_other(self):
        """Both are open at once; each push must still be accepted."""
        first = self.store(); self.save(first); first.publish()
        mine, yr_archive = self.store(), GitStore(str(self.remote)); self.addCleanup(yr_archive.close)
        self.assertFalse((yr_archive.repo / lr.ROOT_PATH).exists())  # the Yr clone does not grow
        self.save(mine, NOW + timedelta(days=1))
        self.assertTrue(mine.publish())
        (yr_archive.repo / "yr.txt").write_text("yr")
        yr_archive.git(yr_archive.repo, "add", "yr.txt")
        yr_archive.git(yr_archive.repo, "commit", "-m", "yr")
        yr_archive.git(yr_archive.repo, "push", "origin", "HEAD:refs/heads/main")
        later = self.store()
        self.commit_main_from_remote()
        self.save(later, NOW + timedelta(days=2))
        self.assertTrue(later.publish())

    def commit_main_from_remote(self):
        self.git("-C", str(self.seed), "pull", "--ff-only", "origin", "main")
        self.commit_main("two")

    def test_saved_files_cannot_be_changed_or_removed(self):
        first = self.store(); self.save(first); first.publish()
        head = self.head(lr.BRANCH)
        for change in (lambda p: p.write_bytes(b"other"), lambda p: p.unlink()):
            store = self.store()
            change(next(store.root.rglob("met-1" + SUFFIX)))
            with self.assertRaisesRegex(RuntimeError, "Long-range archive: existing files changed"):
                store.publish()
        store = self.store()
        (store.root / "note.txt").write_text("plain")
        with self.assertRaisesRegex(RuntimeError, "non-additive"):
            store.publish()
        self.assertEqual(self.head(lr.BRANCH), head)

    def test_a_failed_push_is_an_error_and_can_be_retried(self):
        store = self.store(); self.save(store); original = store.git
        def failing(repo, *args):
            if args[0] == "push":
                raise RuntimeError("Long-range archive: Git operation failed")
            return original(repo, *args)
        with patch.object(store, "git", side_effect=failing), self.assertRaises(RuntimeError):
            store.publish()
        retry = self.store()
        self.assertEqual(self.save(retry, NOW + timedelta(hours=4))["sources"]["met"]["new"], 2)
        self.assertTrue(retry.publish())


class SwitchTest(unittest.TestCase):
    ENV = {"WX_LONGRANGE_ENABLED": "1", "WX_YR_ARCHIVE_REPO": "owner/archive", "WX_YR_ARCHIVE_TOKEN": "token",
           "GITHUB_REPOSITORY": "owner/project"}

    def main(self) -> tuple[int, str]:
        out = io.StringIO()
        with redirect_stdout(out):
            code = lr.main()
        return code, out.getvalue()

    def test_off_by_default_without_network_or_storage(self):
        for value in (None, "0", ""):
            env = {k: v for k, v in os.environ.items() if k != "WX_LONGRANGE_ENABLED"}
            if value is not None:
                env["WX_LONGRANGE_ENABLED"] = value
            with patch.dict(os.environ, env, clear=True), patch("cloud.longrange.open_store") as store, \
                    patch("cloud.longrange.requests.Session") as session:
                self.assertEqual(self.main(), (0, "long-range: off\n"))
            store.assert_not_called(); session.assert_not_called()

    def test_destination_must_be_the_configured_private_repository(self):
        ok = {"private": True, "full_name": "owner/archive", "archived": False}
        with test_key(), patch.dict(os.environ, self.ENV), patch("cloud.longrange.requests.get") as get, \
                patch("cloud.longrange.LongRangeStore") as store:
            for bad in ({"private": False}, {"full_name": "owner/other"}, {"archived": True}):
                get.return_value = response(json.dumps({**ok, **bad}))
                with self.assertRaises(ValueError):
                    lr.open_store()
            get.return_value = response("{}", 404)
            with self.assertRaises(RuntimeError):
                lr.open_store()
            store.assert_not_called()
            get.return_value = response(json.dumps(ok))
            lr.open_store()
            store.assert_called_once_with("https://github.com/owner/archive.git", "token")
            get.reset_mock()
            for bad in ({"WX_YR_ARCHIVE_REPO": "owner/project"}, {"WX_YR_ARCHIVE_REPO": ""}, {"WX_YR_ARCHIVE_TOKEN": ""}):
                with patch.dict(os.environ, bad), self.assertRaises(ValueError):
                    lr.open_store()
            get.assert_not_called()

    def test_exit_code_fails_for_finished_gaps_but_not_while_retries_remain(self):
        base = {"day": "2027-01-10", "sources": {"met": {"new": 1, "saved": 1, "expected": 2}}, "errors": ["met SN2: Timeout"]}
        for gaps, code in (([], 0), (["2027-01-09"], 1)):
            store = Mock()
            with patch.dict(os.environ, self.ENV), patch("cloud.longrange.open_store", return_value=store), \
                    patch("cloud.longrange.save_day", return_value={**base, "incomplete_days": gaps}):
                got, text = self.main()
            self.assertEqual(got, code)
            self.assertIn("met: 1/2 stations", text)
            store.close.assert_called_once()


class SeparationTest(unittest.TestCase):
    """The winter test and the main collection must not notice this feature."""

    def setUp(self):
        self.workflow = (ROOT / ".github" / "workflows" / "longrange.yml").read_text(encoding="utf-8")

    def test_the_pipeline_does_not_use_it_and_it_does_not_use_the_pipeline(self):
        source = (ROOT / "cloud" / "longrange.py").read_text(encoding="utf-8")
        imported = set(re.findall(r"^from \.(\w+) import", source, re.M))
        self.assertEqual(imported, {"archive", "archive_storage", "config", "openmeteo", "store", "timeutil"})
        self.assertIn("from .store import _fernet\n", source)  # the key only, not State
        for path in (ROOT / "cloud").glob("*.py"):
            if path.name != "longrange.py":
                self.assertNotIn("longrange", path.read_text(encoding="utf-8"), path.name)
        self.assertNotIn("longrange", (ROOT / ".github" / "workflows" / "collect.yml").read_text(encoding="utf-8").lower())

    def test_workflow_is_off_by_default_and_cannot_delay_or_write_to_this_repository(self):
        self.assertIn("if: vars.WX_LONGRANGE_ENABLED == '1'", self.workflow)
        self.assertIn("group: longrange", self.workflow)
        self.assertIn("contents: read", self.workflow)
        self.assertNotIn("write", self.workflow)
        self.assertIn("persist-credentials: false", self.workflow)

    def test_workflow_installs_the_lock_file_and_gives_secrets_to_one_step(self):
        self.assertIn("pip install --no-deps -r cloud/requirements-lock.txt", self.workflow)
        before, last = self.workflow.split("- name: Save today's long-range forecasts", 1)
        self.assertNotIn("secrets.", before)
        self.assertEqual(sorted(re.findall(r"secrets\.(\w+)", last)),
                         ["MET_USER_AGENT", "WX_STATE_KEY", "WX_YR_ARCHIVE_TOKEN"])


if __name__ == "__main__":
    unittest.main()
