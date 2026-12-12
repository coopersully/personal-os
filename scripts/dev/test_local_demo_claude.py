import contextlib
import datetime as dt
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

host = runpy.run_path(str(Path(__file__).with_name("local-demo-claude.py")))


class SundayClock(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 11, 29, 8, 0, tzinfo=tz)


class LocalRoutineTests(unittest.TestCase):
    def test_sunday_snapshots_once_and_keeps_order_on_small_updates(self):
        manager = host["LocalManager"].__new__(host["LocalManager"])
        manager.timezone = ZoneInfo("America/Chicago")
        publications, weekly_calls = [], []
        board = {"date": "2026-11-29", "revision": 0, "published": False,
                 "composition": {"cards": ["schedule"], "summaries": {}}}
        scopes = []
        @contextlib.contextmanager
        def grant(_, requested):
            scopes.extend(requested)
            yield "bounded"
        def api(path, body=None, method=None, token=None):
            if path == "/v1/weather":
                return {"weather":{"temperatureF":38,"condition":"Rain","observedAt":"2026-11-29T14:00:00Z","location":{"city":"Private"}}}
            if token is None:
                self.assertEqual(path, "/v1/today/dashboard")
                return board
            self.assertEqual(token, "bounded")
            if path.endswith("/weekly-review"):
                weekly_calls.append(body)
                return {"saved": body is not None or len(weekly_calls) > 1, "observedAt":"2026-11-29T14:00:00Z", "tasks": {"due": 4, "completedByEnd": 3}}
            if path.endswith("/dashboard"):
                if method == "PUT":
                    publications.append(body)
                    board.update({"published": True, "revision": board["revision"] + 1,
                                  "composition": {"cards": body["cards"], "summaries": body["summaries"]}})
                return board
            return {"requests": []}
        def ask(payload, instructions):
            self.assertEqual(payload["records"]["weeklyReview"]["tasks"]["due"], 4)
            self.assertEqual(payload["records"]["weather"], {"temperatureF":38,"condition":"Rain","observedAt":"2026-11-29T14:00:00Z"})
            if payload["morning"]:
                return '{"cards":["review","schedule"],"summaries":{"review":"Three of four completed"}}'
            return '{"reason":"content_update","summaries":{"review":"Latest observation"}}'
        manager.api = api
        manager.grant = grant
        manager.ask_claude = ask
        with patch.object(dt, "datetime", SundayClock):
            manager.update_dashboard()
            manager.update_dashboard()
        self.assertEqual(weekly_calls, [None, {}, None])
        self.assertEqual([row["reason"] for row in publications], ["morning", "content_update"])
        self.assertEqual(publications[1]["cards"], ["review", "schedule"])
        self.assertIn("today:delegate", scopes)
        self.assertNotIn("finances:write", scopes)

    def test_custom_morning_hour_skips_without_a_new_grant(self):
        manager = host["LocalManager"].__new__(host["LocalManager"])
        manager.timezone = ZoneInfo("America/Chicago")
        manager.api = lambda path: {"morningHour": 10}
        with patch.object(dt, "datetime", SundayClock):
            manager.update_dashboard()

    def test_missed_sunday_is_included_on_monday_only_when_enabled(self):
        class MondayClock(dt.datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2026, 11, 30, 8, 0, tzinfo=tz)
        for enabled in [False, True]:
            manager = host["LocalManager"].__new__(host["LocalManager"])
            manager.timezone = ZoneInfo("America/Chicago")
            manager.grant = lambda *_: contextlib.nullcontext("bounded")
            weekly_calls = []
            def api(path, body=None, method=None, token=None):
                if path.endswith("/dashboard"):
                    return {"published":False,"date":"2026-11-30","revision":0,"composition":{"cards":[]},
                            "morningHour":8,"weeklyReviewEnabled":enabled}
                if path.endswith("/weekly-review"):
                    weekly_calls.append(body)
                    return {"saved":body is not None,"observedAt":"2026-11-30T14:00:00Z"}
                return {"requests":[]}
            def ask(payload, instructions):
                self.assertEqual("weeklyReview" in payload["records"], enabled)
                self.assertEqual(payload["records"]["weather"], "Unavailable")
                return '{"cards":["note"],"summaries":{"note":"Morning"}}'
            manager.api, manager.ask_claude = api, ask
            with patch.object(dt,"datetime",MondayClock):
                manager.update_dashboard()
            self.assertEqual(weekly_calls,[None,{}] if enabled else [])

    def test_queued_reply_reads_only_its_preceding_history_across_pages(self):
        manager = host["LocalManager"].__new__(host["LocalManager"])
        manager.timezone = ZoneInfo("UTC")
        manager.workspace_records = lambda: {}
        def row(i):
            return {"id": str(i), "direction": "inbound", "senderKind":"user",
                    "text": "Decline unrelated decision" if i > 21 else str(i)}
        pages = {
            "/v1/manager/conversation?timeZone=UTC": (range(80, 140), "80"),
            "/v1/manager/conversation?timeZone=UTC&before=80": (range(20, 81), "20"),
            "/v1/manager/conversation?timeZone=UTC&before=20": (range(1, 21), None),
        }
        def api(path):
            indices, before = pages.pop(path)
            return {"local":True, "ready":True, "messages":[row(i) for i in indices], "before": before}
        manager.api = api
        def ask(payload, instructions):
            self.assertEqual(payload["message"], "21")
            self.assertEqual(payload["previousMessages"], [{"speaker":"user","text":str(i)} for i in range(9, 21)])
            return '{"answer":"Read the intended question."}'
        manager.ask_claude = ask
        self.assertEqual(manager.answer("21"), "Read the intended question.")
        self.assertFalse(pages)

    def test_history_cursor_loops_and_transport_changes_fail_before_claude(self):
        manager = host["LocalManager"].__new__(host["LocalManager"])
        for second in [
            {"local": True, "ready": True, "messages": [], "before":"again"},
            {"local": False, "ready": True, "messages": [], "before":None},
            {"local": True, "ready": False, "messages": [], "before":None},
            {"local": True, "ready": True, "messages": [], "before":None},
        ]:
            pages = iter([{"local":True, "ready":True, "messages":[], "before":"again"}, second])
            manager.api = lambda _: next(pages)
            with self.assertRaises(RuntimeError):
                manager.answer("missing")

    def test_repeated_specialist_request_reuses_the_existing_answer(self):
        manager = host["LocalManager"].__new__(host["LocalManager"])
        ident = "ff4af572-c367-48ec-9ed8-7a0d53189251"
        request_id = str(host["uuid"].uuid5(host["uuid"].UUID(ident), "calendar"))
        manager.grant = lambda *_: contextlib.nullcontext("test")
        manager.api = lambda path, token: {"requests": [{"id":request_id,"answer":"3:30 is free"}]}
        self.assertEqual(manager.delegate("calendar", "Check the afternoon", ident), "3:30 is free")


if __name__ == "__main__":
    unittest.main()
