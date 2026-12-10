import gc
import http.client
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import app as trainer_app  # noqa: E402

SECRET_KEYS = {"answer_index", "reference_answer", "rubric", "explanation", "accepted_synonyms", "calc_steps"}


class TrainerBackendTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = Path(self.tmpdir.name) / "test_trainer.db"
        self.srv = trainer_app.create_server(host="127.0.0.1", port=0, db_path=self.db_path)
        self.port = self.srv.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        if getattr(self, "srv", None) is not None:
            self.srv.shutdown()
            self.srv.server_close()
        gc.collect()
        self.tmpdir.cleanup()

    def _req(self, method: str, path: str, body: dict | str | None = None, headers: dict | None = None):
        url = f"{self.base_url}{path}"
        data = None
        req_headers = dict(headers or {})
        if body is not None:
            if isinstance(body, str):
                data = body.encode("utf-8")
            else:
                data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, json.loads(raw)
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"raw": raw}
            return exc.code, parsed

    def _assert_no_secrets(self, q_dict: dict) -> None:
        for k in SECRET_KEYS:
            self.assertNotIn(k, q_dict, f"Secret field '{k}' leaked in {q_dict.get('id')}")

    def test_01_no_answer_leakage_and_blind_isolation(self) -> None:
        # Check /api/next-question across courses
        for course in ("认知心理学", "发展心理学", "心理测量"):
            qs = urllib.parse.urlencode({"course": course, "mode": "practice"})
            status, data = self._req("GET", f"/api/next-question?{qs}")
            self.assertEqual(status, 200)
            q = data["question"]
            self.assertIsNotNone(q)
            self._assert_no_secrets(q)
            self.assertFalse(q.get("blind_test", False))

        # Check /api/variant
        qs = urllib.parse.urlencode({"course": "认知心理学", "topic": "注意力模型", "exclude_id": "none"})
        status, data = self._req("GET", f"/api/variant?{qs}")
        self.assertEqual(status, 200)
        if data["question"]:
            self._assert_no_secrets(data["question"])
            self.assertFalse(data["question"].get("blind_test", False))

        # Check /api/exam-paper past & blind
        for kind in ("past", "blind"):
            qs = urllib.parse.urlencode({"course": "认知心理学", "kind": kind})
            status, paper = self._req("GET", f"/api/exam-paper?{qs}")
            self.assertEqual(status, 200)
            total_q = 0
            for sec in paper["sections"]:
                for q in sec["questions"]:
                    total_q += 1
                    self._assert_no_secrets(q)
                    if kind == "blind":
                        self.assertTrue(q.get("blind_test", False))
            self.assertGreater(total_q, 0)

        # Ensure blind_test questions are never returned by /api/next-question even across 40 draws
        for _ in range(40):
            status, data = self._req("GET", "/api/next-question?mode=practice")
            self.assertEqual(status, 200)
            if data["question"]:
                self.assertFalse(data["question"].get("blind_test", False))

    def test_02_objective_wrong_queue_and_history(self) -> None:
        # Pick a choice question from exported bank to know wrong vs right index
        _, bank = self._req("GET", "/api/admin/export")
        choice_q = next(q for q in bank["questions"] if q["type"] == "choice" and not q.get("blind_test"))
        qid = choice_q["id"]
        correct_idx = choice_q["answer_index"]
        wrong_idx = (correct_idx + 1) % len(choice_q["options"])

        # Submit wrong answer
        status, res = self._req("POST", "/api/submit", {"question_id": qid, "answer": wrong_idx, "mode": "practice"})
        self.assertEqual(status, 200)
        self.assertFalse(res["is_correct"])

        # Appears in wrong queue
        status, wq = self._req("GET", "/api/wrong-queue")
        self.assertEqual(status, 200)
        self.assertIn(qid, [item["question_id"] for item in wq["items"]])

        # Re-answer correctly in review mode -> dequeued
        status, res2 = self._req("POST", "/api/submit", {"question_id": qid, "answer": correct_idx, "mode": "review"})
        self.assertEqual(status, 200)
        self.assertTrue(res2["is_correct"])

        status, wq2 = self._req("GET", "/api/wrong-queue")
        self.assertEqual(status, 200)
        self.assertNotIn(qid, [item["question_id"] for item in wq2["items"]])

        # Overview preserves first_total & retest_total history
        status, ov = self._req("GET", "/api/overview")
        self.assertEqual(status, 200)
        cstat = next(c for c in ov["courses"] if c["course"] == choice_q["course"])
        self.assertGreaterEqual(cstat["first_total"], 1)
        self.assertGreaterEqual(cstat["retest_total"], 1)

    def test_03_subjective_self_grade(self) -> None:
        _, bank = self._req("GET", "/api/admin/export")
        short_q = next(
            q for q in bank["questions"] if q["type"] == "short" and len(q.get("rubric") or []) >= 2 and not q.get("blind_test")
        )
        qid = short_q["id"]

        status, sub = self._req("POST", "/api/submit", {"question_id": qid, "answer": "部分作答", "mode": "practice"})
        self.assertEqual(status, 200)
        self.assertTrue(sub["needs_self_grade"])
        self.assertEqual(sub["reference_answer"], short_q["reference_answer"])
        self.assertEqual(sub["rubric"], short_q["rubric"])

        # Partial check -> not correct -> enters wrong queue
        status, sg1 = self._req(
            "POST",
            "/api/self-grade",
            {"question_id": qid, "checked_indices": [0], "mode": "practice", "user_answer": "部分作答"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(sg1["score"], 1)
        self.assertEqual(sg1["max_score"], len(short_q["rubric"]))
        self.assertFalse(sg1["is_correct"])

        _, wq = self._req("GET", "/api/wrong-queue")
        self.assertIn(qid, [item["question_id"] for item in wq["items"]])

        # Full check -> correct -> cleared from wrong queue
        all_idx = list(range(len(short_q["rubric"])))
        status, sg2 = self._req(
            "POST",
            "/api/self-grade",
            {"question_id": qid, "checked_indices": all_idx, "mode": "review", "user_answer": "完整作答"},
        )
        self.assertEqual(status, 200)
        self.assertTrue(sg2["is_correct"])

        _, wq2 = self._req("GET", "/api/wrong-queue")
        self.assertNotIn(qid, [item["question_id"] for item in wq2["items"]])

    def test_04_next_day_mastery_rule(self) -> None:
        _, bank = self._req("GET", "/api/admin/export")
        by_topic: dict[str, list[dict]] = {}
        for q in bank["questions"]:
            if q["course"] == "认知心理学" and q["type"] in ("choice", "judge") and not q.get("blind_test"):
                by_topic.setdefault(q["topic"], []).append(q)
        topic, qs = next((t, lst) for t, lst in by_topic.items() if len(lst) >= 2)
        q1, q2 = qs[0], qs[1]

        # Day 1: answer 2 distinct questions correctly -> still 'practicing'
        _, r1 = self._req(
            "POST",
            "/api/submit",
            {"question_id": q1["id"], "answer": q1["answer_index"], "mode": "practice", "simulated_day": "2099-01-01"},
        )
        self.assertEqual(r1["mastery_status"], "practicing")

        _, r2 = self._req(
            "POST",
            "/api/submit",
            {"question_id": q2["id"], "answer": q2["answer_index"], "mode": "practice", "simulated_day": "2099-01-01"},
        )
        self.assertEqual(r2["mastery_status"], "practicing")

        # Day 2: retest distinct question -> becomes 'mastered'
        _, r3 = self._req(
            "POST",
            "/api/submit",
            {"question_id": q2["id"], "answer": q2["answer_index"], "mode": "review", "simulated_day": "2099-01-02"},
        )
        self.assertEqual(r3["mastery_status"], "mastered")

    def test_05_import_idempotency_conflict_rollback_and_snapshots(self) -> None:
        new_q = {
            "id": "unit-test-import-001",
            "course": "心理测量",
            "topic": "信度与测量标准误",
            "type": "choice",
            "difficulty": "basic",
            "prompt": "单元测试新增题：当测量信度提高时，测量标准误如何变化？",
            "options": ["增大", "减小", "不变", "先增后减"],
            "answer_index": 1,
            "explanation": "SEM = SD * sqrt(1 - r_xx)，信度越高，SEM 越小。",
            "source": {"kind": "依据教材或课件自编", "reference": "测试校验"},
        }

        # 1. Valid import -> added=1
        status, res = self._req("POST", "/api/admin/import", {"schema_version": 1, "questions": [new_q]})
        self.assertEqual(status, 200)
        self.assertEqual(res["added"], 1)

        # 2. Identical re-import -> duplicate=1
        status, res2 = self._req("POST", "/api/admin/import", {"schema_version": 1, "questions": [new_q]})
        self.assertEqual(status, 200)
        self.assertEqual(res2["duplicate"], 1)
        self.assertEqual(res2["added"], 0)

        # 3. Same ID with modified prompt -> conflict=1, original preserved
        mod_q = dict(new_q, prompt="修改后的冲突题干")
        status, res3 = self._req("POST", "/api/admin/import", {"schema_version": 1, "questions": [mod_q]})
        self.assertEqual(status, 200)
        self.assertEqual(res3["conflict"], 1)
        self.assertIn("unit-test-import-001", res3["conflict_ids"])

        # 4. Batch with 1 valid + 1 invalid -> 400 and full rollback
        batch_q = dict(new_q, id="unit-test-import-002", prompt="不应被提交的题目")
        bad_q = {"id": "unit-test-bad", "course": "心理测量", "type": "choice"}  # missing fields
        status, err = self._req("POST", "/api/admin/import", {"schema_version": 1, "questions": [batch_q, bad_q]})
        self.assertEqual(status, 400)

        _, exported = self._req("GET", "/api/admin/export")
        ids = {q["id"] for q in exported["questions"]}
        self.assertIn("unit-test-import-001", ids)
        self.assertNotIn("unit-test-import-002", ids)

        # 5. Snapshot rollback restores earlier count
        status, snaps = self._req("GET", "/api/admin/snapshots")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(snaps), 2)
        earliest_snap = snaps[-1]
        status, rb = self._req("POST", "/api/admin/rollback", {"snapshot_id": earliest_snap["id"]})
        self.assertEqual(status, 200)
        self.assertEqual(rb["question_count"], earliest_snap["question_count"])

        _, exported_after = self._req("GET", "/api/admin/export")
        ids_after = {q["id"] for q in exported_after["questions"]}
        self.assertNotIn("unit-test-import-001", ids_after)

    def test_06_persistence_across_restart(self) -> None:
        status, res = self._req("POST", "/api/plan/toggle", {"day_num": 3, "slot_idx": 1, "done": True})
        self.assertEqual(status, 200)
        status, res2 = self._req("POST", "/api/glossary/mark", {"id": "cog-01", "mastery_state": "known"})
        self.assertEqual(status, 200)

        # Restart server on same SQLite DB
        self.srv.shutdown()
        self.srv.server_close()
        self.srv = trainer_app.create_server(host="127.0.0.1", port=0, db_path=self.db_path)
        self.port = self.srv.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()

        _, ov = self._req("GET", "/api/overview")
        found_plan = any(p["day_num"] == 3 and p["slot_idx"] == 1 and p["done"] for p in ov["plan_progress"])
        self.assertTrue(found_plan)

        _, gl = self._req("GET", "/api/glossary")
        term = next((t for t in gl if t["id"] == "cog-01"), None)
        if term:
            self.assertEqual(term["mastery_state"], "known")

    def test_07_security_origin_and_body_limit(self) -> None:
        # Cross-origin POST -> 403
        status, err = self._req(
            "POST",
            "/api/plan/toggle",
            {"day_num": 1, "slot_idx": 0, "done": True},
            headers={"Origin": "http://evil.example"},
        )
        self.assertEqual(status, 403)

        # Oversized body (> 5MB) -> 413
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.putrequest("POST", "/api/admin/import")
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", str(5 * 1024 * 1024 + 1024))
        conn.endheaders()
        resp = conn.getresponse()
        self.assertEqual(resp.status, 413)
        conn.close()

    def test_08_health_and_progress_sync(self) -> None:
        status, health = self._req("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")
        self.assertGreaterEqual(health["questions"], 270)

        self._req("POST", "/api/plan/toggle", {"day_num": 2, "slot_idx": 0, "done": True})
        status, exp = self._req("GET", "/api/progress/export")
        self.assertEqual(status, 200)
        self.assertTrue(any(p["day_num"] == 2 and p["slot_idx"] == 0 and p["done"] for p in exp["plan_progress"]))

    def test_09_past_exams_endpoint(self) -> None:
        status, pe = self._req("GET", "/api/past-exams")
        self.assertEqual(status, 200)
        self.assertEqual(len(pe["archives"]), 7)
        self.assertEqual(pe["stats"]["total_images"], 29)
        self.assertEqual(sum(a.get("image_count", 0) for a in pe["archives"]), 29)
        self.assertGreater(len(pe["questions"]), 50)
        for q in pe["questions"]:
            self._assert_no_secrets(q)
            self.assertFalse(q.get("blind_test", False))
            self.assertIn(q["source"]["kind"], ("历史题面", "回忆题整理", "根据旧题改编"))

        # Verify an extracted past-exam image is served cleanly
        img_url = f"{self.base_url}/static/past_exams/cog_2025_2026_p01_i01.png"
        with urllib.request.urlopen(img_url, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            self.assertGreater(len(resp.read()), 1000)

    def test_10_srs_stars_sync_cheatsheets_and_ai_endpoints(self) -> None:
        # 1. Cheatsheets
        status, cs = self._req("GET", "/api/cheatsheets")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(cs["formulas"]), 10)
        self.assertGreaterEqual(len(cs["paradigms"]), 15)

        # 2. SM-2 SRS review & due
        status, r = self._req("POST", "/api/srs/review", {"item_type": "glossary", "item_id": "cog-01", "rating": 2})
        self.assertEqual(status, 200)
        self.assertEqual(r["interval_days"], 1.0)
        status, due = self._req("GET", "/api/srs/due")
        self.assertEqual(status, 200)
        self.assertIn("due_glossary", due)

        # 3. Star toggle & list
        status, st1 = self._req("POST", "/api/star/toggle", {
            "item_type": "past_q", "item_id": "cog-008", "course": "认知心理学", "title": "23-24 问答14", "snippet": "测试星标"
        })
        self.assertEqual(status, 200)
        self.assertTrue(st1["starred"])
        status, stars = self._req("GET", "/api/stars")
        self.assertEqual(status, 200)
        self.assertTrue(any(s["item_id"] == "cog-008" for s in stars))

        # 4. Sync push & pull + progress restore
        status, push = self._req("POST", "/api/sync/push", {"code": "ZJU2026"})
        self.assertEqual(status, 200)
        self.assertEqual(push["code"], "ZJU2026")
        status, pull = self._req("GET", "/api/sync/pull?code=ZJU2026")
        self.assertEqual(status, 200)
        self.assertTrue(pull["ok"])
        status, rst = self._req("POST", "/api/progress/restore", pull["bundle"])
        self.assertEqual(status, 200)
        self.assertTrue(rst["ok"])

        # 5. AI status & mocked chat/grade (no real network in unit test)
        status, st_ai = self._req("GET", "/api/ai/status")
        self.assertEqual(status, 200)
        self.assertIn("default_model", st_ai)
        self.assertNotIn("api_key", json.dumps(st_ai).lower())

        orig_call = trainer_app.ai_client.call_gemini
        try:
            trainer_app.ai_client.call_gemini = lambda **kw: {
                "ok": True,
                "interaction_id": "int_mock_1",
                "model": "gemini-3.8-flash",
                "text": '{"matched_indices": [0], "score": 1, "max_score": 2, "feedback": "命中核心点", "missing_keywords": ["IOR"], "upgrade_sentence": "补充返回抑制"}',
            }
            status, chat = self._req(
                "POST",
                "/api/ai/chat",
                {"message": "什么是 IOR？", "context": "认知心理学"},
                headers={"X-Ai-Provider": "gemini", "X-Gemini-Api-Key": "test-fake-key"},
            )
            self.assertEqual(status, 200)
            self.assertEqual(chat["interaction_id"], "int_mock_1")

            _, bank = self._req("GET", "/api/admin/export")
            sq = next(q for q in bank["questions"] if q["type"] == "short" and len(q.get("rubric") or []) >= 2)
            status, gr = self._req(
                "POST",
                "/api/ai/grade",
                {"question_id": sq["id"], "user_answer": "我的回答"},
                headers={"X-Ai-Provider": "gemini", "X-Gemini-Api-Key": "test-fake-key"},
            )
            self.assertEqual(status, 200)
            self.assertEqual(gr["matched_indices"], [0])
        finally:
            trainer_app.ai_client.call_gemini = orig_call

    def test_11_multi_course_studio_and_video_crud(self) -> None:
        # 1. List initial 3 courses & seeded videos
        sc, courses = self._req("GET", "/api/courses")
        self.assertEqual(sc, 200)
        self.assertEqual(len(courses), 3)
        sc, vids = self._req("GET", "/api/videos")
        self.assertEqual(sc, 200)
        self.assertGreaterEqual(len(vids), 15)

        # 2. Create a next-semester course
        sc, created = self._req("POST", "/api/courses/create", {
            "name": "神经科学导论",
            "semester": "2026–2027 秋冬",
            "accent": "rose",
            "weight_label": "期末占比 60%",
            "subtitle": "动作电位 / 突触 / 神经环路",
        })
        self.assertEqual(sc, 200)
        self.assertTrue(created["ok"])

        # Overview dynamically includes the new course
        _, ov = self._req("GET", "/api/overview")
        self.assertIn("神经科学导论", [c["course"] for c in ov["courses"]])

        # 3. Add a custom lesson, Bilibili video, and custom past exam
        sc, ml = self._req("POST", "/api/lessons/create", {
            "course": "神经科学导论",
            "topic": "动作电位与离子通道",
            "plain_summary": "钠离子内流去极化，钾离子外流复极化。",
            "bilingual_key_points": ["**去极化 (Depolarization)**：电压门控钠通道开放"],
        })
        self.assertEqual(sc, 200)

        sc, bv = self._req("POST", "/api/videos/create", {
            "course": "神经科学导论",
            "topic": "动作电位与离子通道",
            "title": "B站动作电位精讲",
            "url": "https://www.bilibili.com/video/BV1xx411c7mD",
            "duration": "12:00",
        })
        self.assertEqual(sc, 200)
        self.assertEqual(bv["provider"], "bilibili")
        self.assertIn("player.bilibili.com", bv["embed_url"])

        sc, pe = self._req("POST", "/api/past-exams/create", {
            "course": "神经科学导论",
            "year_label": "2025–2026 回忆卷",
            "title": "神经科学导论期末真题",
            "content": "一、简答题\n1. 简述静息电位与动作电位的离子机制。",
        })
        self.assertEqual(sc, 200)
        _, all_pe = self._req("GET", "/api/past-exams")
        self.assertTrue(any(a["course"] == "神经科学导论" for a in all_pe["archives"]))

        # 4. Export & delete & re-import Course Pack
        sc, pack = self._req("GET", "/api/courses/export-pack?course=" + urllib.parse.quote("神经科学导论"))
        self.assertEqual(sc, 200)
        self.assertGreaterEqual(len(pack["micro_lessons"]), 2)
        self.assertEqual(len(pack["videos"]), 1)

        sc, dl = self._req("POST", "/api/courses/delete", {"name": "神经科学导论"})
        self.assertEqual(sc, 200)
        sc, imp = self._req("POST", "/api/courses/import-pack", pack)
        self.assertEqual(sc, 200)
        self.assertEqual(imp["course"], "神经科学导论")
        self.assertEqual(imp["videos"], 1)

    def test_12_runtime_and_file_ingestion(self) -> None:
        import base64
        sc, rt = self._req("GET", "/api/runtime")
        self.assertEqual(sc, 200)
        self.assertIn("app_version", rt)
        self.assertIn("capabilities", rt)

        orig_uploads = trainer_app.USER_UPLOADS_DIR
        trainer_app.USER_UPLOADS_DIR = Path(self.tmpdir.name) / "uploads"
        try:
            # 1. Lecture TXT ingestion with auto_create_lesson
            txt_b64 = base64.b64encode("第一章 突触可塑性\n长时程增强 LTP 是记忆巩固的细胞基础。\nNMDA 受体是重合检测器。".encode("utf-8")).decode("ascii")
            sc, res = self._req("POST", "/api/studio/ingest-file", {
                "mode": "lecture",
                "course": "认知心理学",
                "topic": "测试导入单元",
                "filename": "lecture_ltp.txt",
                "content_b64": txt_b64,
                "auto_create_lesson": True,
            })
            self.assertEqual(sc, 200)
            self.assertTrue(res["ok"])
            self.assertIsNotNone(res["lesson"])

            # 2. PDF slide ingestion if PyMuPDF is available
            if rt["capabilities"].get("pdf"):
                import fitz
                doc = fitz.open()
                page = doc.new_page()
                page.insert_text((72, 72), "Neuroscience Test Slide 1: Action Potential & Sodium Channels")
                pdf_bytes = doc.tobytes()
                doc.close()
                sc, pdf_res = self._req("POST", "/api/studio/ingest-file", {
                    "mode": "lecture",
                    "course": "认知心理学",
                    "topic": "PDF解析测试",
                    "filename": "demo_slides.pdf",
                    "content_b64": base64.b64encode(pdf_bytes).decode("ascii"),
                    "auto_create_lesson": True,
                })
                self.assertEqual(sc, 200)
                self.assertEqual(pdf_res["image_count"], 1)
                sc_sl, slides = self._req("GET", "/api/slides")
                self.assertEqual(sc_sl, 200)
                matched_sl = next(s for s in slides if s["id"] == pdf_res["slide_ids"][0])
                with urllib.request.urlopen(f"{self.base_url}{matched_sl['url']}", timeout=5) as img_r:
                    self.assertEqual(img_r.status, 200)
                    self.assertGreater(len(img_r.read()), 500)

            # 3. Past exam DOCX ingestion if python-docx is available
            if rt["capabilities"].get("docx"):
                import io
                import docx
                d = docx.Document()
                d.add_paragraph("一、简答题")
                d.add_paragraph("1. 简述工作记忆模型中的四个核心成分。")
                buf = io.BytesIO()
                d.save(buf)
                sc, pe_res = self._req("POST", "/api/studio/ingest-file", {
                    "mode": "past_exam",
                    "course": "认知心理学",
                    "year_label": "2026 测试卷",
                    "title": "DOCX 自动解析原卷",
                    "filename": "past_demo.docx",
                    "content_b64": base64.b64encode(buf.getvalue()).decode("ascii"),
                })
                self.assertEqual(sc, 200)
                self.assertTrue(pe_res["ok"])
                _, all_pe = self._req("GET", "/api/past-exams")
                self.assertTrue(any(a["title"] == "DOCX 自动解析原卷" for a in all_pe["archives"]))
        finally:
            trainer_app.USER_UPLOADS_DIR = orig_uploads

    def test_13_generated_videos_and_range_streaming(self) -> None:
        sc, vids = self._req("GET", "/api/videos")
        self.assertEqual(sc, 200)
        bili = [v for v in vids if v["provider"] == "bilibili"]
        self.assertGreaterEqual(len(bili), 40)
        self.assertFalse(any("classroom.zju.edu.cn" in v["url"] for v in vids))

        sc, gv = self._req("GET", "/api/generated-videos")
        self.assertEqual(sc, 200)
        self.assertIn("cog-ml-07", gv)
        # Verify HTTP 206 Range Request streaming for HTML5 <video> seeking
        req = urllib.request.Request(
            f"{self.base_url}{gv['cog-ml-07']['url']}",
            headers={"Range": "bytes=0-1023"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            self.assertEqual(resp.status, 206)
            self.assertEqual(resp.headers.get("Accept-Ranges"), "bytes")
            self.assertTrue((resp.headers.get("Content-Range") or "").startswith("bytes 0-1023/"))
            self.assertEqual(len(resp.read()), 1024)

    def test_14_multi_provider_ai_engine(self) -> None:
        from unittest import mock
        import ai_client

        # 1. /api/ai/status reports multi-provider capabilities
        sc, st = self._req("GET", "/api/ai/status")
        self.assertEqual(sc, 200)
        self.assertIn("chatgpt_sub", st)
        self.assertIn("chatgpt_sub_models", st)
        self.assertIn(st["default_provider"], ("chatgpt_sub", "gemini"))

        # 2. Gemini HTTP 503 auto-retry + fallback to gemini-3.5-flash-lite
        calls: list[str] = []

        def fake_post(endpoint, data, headers, timeout, max_transport_retries=3):
            payload = json.loads(data.decode("utf-8"))
            calls.append(payload["model"])
            if payload["model"] == "gemini-3.8-flash":
                return 503, json.dumps({"error": {"message": "high demand"}})
            return 200, json.dumps({
                "id": "int-fallback-1",
                "steps": [{"type": "model_output", "content": [{"type": "text", "text": "Fallback OK"}]}],
            })

        with mock.patch.object(ai_client, "_post_json_raw", side_effect=fake_post), mock.patch.object(ai_client.time, "sleep"):
            res = ai_client.call_gemini("test-key", "hello", model="gemini-3.8-flash")
        self.assertTrue(res["ok"])
        self.assertEqual(res["model"], "gemini-3.5-flash-lite")
        self.assertEqual(calls, ["gemini-3.8-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"])
        self.assertIn("Fallback OK", res["text"])

        # 3. ChatGPT subscription provider works with zero API key & multi-turn resume
        seen_cmds: list[list[str]] = []

        def fake_sub_run(cmd, **kwargs):
            seen_cmds.append(cmd)
            out_idx = cmd.index("-o") + 1
            Path(cmd[out_idx]).write_text("订阅回答成功", encoding="utf-8")
            m = mock.MagicMock()
            m.returncode = 0
            m.stdout = '{"type":"thread.started","thread_id":"tid-abc-123"}\n'
            m.stderr = ""
            return m

        fake_status = {"installed": True, "logged_in": True, "mode": "chatgpt", "detail": "Logged in using ChatGPT", "binary": "codex.cmd"}
        with mock.patch.object(ai_client, "get_chatgpt_sub_status", return_value=fake_status), mock.patch.object(ai_client.subprocess, "run", side_effect=fake_sub_run):
            sc1, c1 = self._req("POST", "/api/ai/chat", {"message": "什么是工作记忆？", "provider": "chatgpt_sub", "model": "chatgpt-sub-fast"})
            self.assertEqual(sc1, 200)
            self.assertEqual(c1["reply"], "订阅回答成功")
            self.assertEqual(c1["interaction_id"], "codex:tid-abc-123")
            self.assertEqual(c1["provider"], "chatgpt_sub")

            sc2, c2 = self._req("POST", "/api/ai/chat", {
                "message": "再举个例子",
                "provider": "chatgpt_sub",
                "model": "chatgpt-sub-fast",
                "previous_interaction_id": c1["interaction_id"],
            })
            self.assertEqual(sc2, 200)
            self.assertIn("resume", seen_cmds[1])
            self.assertIn("tid-abc-123", seen_cmds[1])

        # 4. OpenAI-compatible provider works without requiring an API key
        def fake_oa_post(endpoint, data, headers, timeout, max_transport_retries=3):
            self.assertTrue(endpoint.endswith("/v1/chat/completions"))
            self.assertNotIn("Authorization", headers)
            return 200, json.dumps({"model": "qwen2.5:7b", "choices": [{"message": {"content": "本地接口回复"}}]})

        with mock.patch.object(ai_client, "_post_json_raw", side_effect=fake_oa_post):
            oa = ai_client.call_openai_compat("测试", base_url="http://127.0.0.1:11434", model="qwen2.5:7b")
        self.assertTrue(oa["ok"])
        self.assertEqual(oa["text"], "本地接口回复")

        # 5. SSE /api/ai/chat-stream streams status + done events cleanly
        def fake_stream(**kwargs):
            yield {"type": "status", "message": "GPT-5 构思中..."}
            yield {"type": "done", "reply": "## 框架图\n\n```mermaid\nflowchart TD\nA[\"核心\"]-->B[\"结论\"]\n```", "interaction_id": "codex:tid-stream-1", "model": "chatgpt-sub-balanced", "provider": "chatgpt_sub", "elapsed_sec": 1.2}

        with mock.patch.object(ai_client, "get_chatgpt_sub_status", return_value=fake_status), mock.patch.object(ai_client, "stream_chatgpt_sub", side_effect=fake_stream):
            sreq = urllib.request.Request(
                f"{self.base_url}/api/ai/chat-stream",
                data=json.dumps({"message": "画框架图", "provider": "chatgpt_sub"}).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(sreq, timeout=10) as sresp:
                self.assertEqual(sresp.status, 200)
                self.assertIn("text/event-stream", sresp.headers.get("Content-Type", ""))
                sse_body = sresp.read().decode("utf-8")
            self.assertIn('"type": "status"', sse_body)
            self.assertIn('"type": "done"', sse_body)
            self.assertIn("codex:tid-stream-1", sse_body)

    def test_15_lecture_transcripts_library_and_search(self) -> None:
        # 1. All 54 proofread lecture transcripts seeded cleanly across 3 courses (lightweight index omits content_md)
        sc, items = self._req("GET", "/api/transcripts")
        self.assertEqual(sc, 200)
        self.assertEqual(len(items), 54)
        self.assertNotIn("content_md", items[0])
        by_c: dict[str, int] = {}
        for it in items:
            by_c[it["course"]] = by_c.get(it["course"], 0) + 1
        self.assertEqual(by_c.get("认知心理学"), 15)
        self.assertEqual(by_c.get("发展心理学"), 23)
        self.assertEqual(by_c.get("心理测量"), 16)

        # 2. Topic filtering links directly to LearnView chapters
        sc, filtered = self._req("GET", "/api/transcripts?course=%E8%AE%A4%E7%9F%A5%E5%BF%83%E7%90%86%E5%AD%A6&topic=%E6%84%8F%E8%AF%86%E4%B8%8E%E5%85%83%E8%AE%A4%E7%9F%A5")
        self.assertEqual(sc, 200)
        self.assertGreaterEqual(len(filtered), 2)

        # 3. Lazy single lecture detail returns full markdown + TOC headings
        sc, detail = self._req("GET", "/api/transcript?id=cog-tr-01")
        self.assertEqual(sc, 200)
        self.assertGreater(len(detail["content_md"]), 40000)
        self.assertGreaterEqual(len(detail["headings"]), 5)

        # 4. Cross-54-lectures full-text search
        sc, sres = self._req("GET", "/api/transcripts/search?q=%E4%B8%89%E5%B1%B1")
        self.assertEqual(sc, 200)
        self.assertGreaterEqual(len(sres["hits"]), 1)
        self.assertTrue(sres["hits"][0]["snippet"])

        # 5. Custom transcript upload & delete for future courses
        sc, cr = self._req("POST", "/api/transcripts/create", {
            "course": "认知心理学",
            "title": "自定义补充讲义测试",
            "topic": "绪论与研究方法",
            "teacher": "测试教授",
            "content_md": "## 一、导论\n\n[00:01:00] 这是自定义导入的讲义测试文本。",
        })
        self.assertEqual(sc, 200)
        self.assertTrue(cr["ok"])
        self.assertEqual(cr["headings_count"], 1)
        sc, _ = self._req("POST", "/api/transcripts/delete", {"id": cr["id"]})
        self.assertEqual(sc, 200)

    def test_16_notes_cards_and_blind_isolation(self) -> None:
        # 1. Transcript highlight note CRUD with client_req_id idempotency
        req_id = "req-note-dedup-001"
        sc1, n1 = self._req("POST", "/api/notes/create", {
            "client_req_id": req_id,
            "course": "认知心理学",
            "transcript_id": "cog-tr-01",
            "block_id": "sec-1",
            "section_heading": "认知革命",
            "timestamp": "00:12:30",
            "quote_text": "大脑是一个积极主动的信息加工系统。",
            "note_text": "高频简答开篇第一句",
            "color": "amber",
        })
        self.assertEqual(sc1, 200)
        self.assertTrue(n1["ok"])
        nid = n1["note"]["id"]

        sc2, n2 = self._req("POST", "/api/notes/create", {
            "client_req_id": req_id,
            "course": "认知心理学",
            "transcript_id": "cog-tr-01",
            "quote_text": "重复请求不应新建记录",
        })
        self.assertEqual(sc2, 200)
        self.assertTrue(n2.get("deduped"))
        self.assertEqual(n2["note"]["id"], nid)

        sc_list, notes = self._req("GET", "/api/notes?transcript_id=cog-tr-01")
        self.assertEqual(sc_list, 200)
        self.assertEqual(len([x for x in notes if x["id"] == nid]), 1)

        # 2. Excerpt -> SRS Flashcard conversion persists in glossary + due SRS queue & links back to note
        sc_card, card = self._req("POST", "/api/notes/to-card", {
            "course": "认知心理学",
            "topic": "绪论与研究方法",
            "front": "信息加工观的核心命题",
            "back": "大脑是主动编码、存储与提取表征的信息加工系统。",
            "en": "Information Processing Approach",
            "source_ref": "认知心理学 · 第 01 讲 [00:12:30]",
            "note_id": nid,
        })
        self.assertEqual(sc_card, 200)
        self.assertTrue(card["ok"])
        card_id = card["card_id"]
        _, due = self._req("GET", "/api/srs/due")
        self.assertTrue(any(g["id"] == card_id for g in due["due_glossary"]))
        _, notes_after = self._req("GET", "/api/notes?transcript_id=cog-tr-01")
        linked = next(x for x in notes_after if x["id"] == nid)
        self.assertEqual(linked["card_id"], card_id)

        sc_del, _ = self._req("POST", "/api/notes/delete", {"id": nid})
        self.assertEqual(sc_del, 200)

        # 3. Transcript search returns exact section_id anchor
        sc_s, sres = self._req("GET", "/api/transcripts/search?q=%E4%B8%89%E5%B1%B1")
        self.assertEqual(sc_s, 200)
        self.assertGreaterEqual(len(sres["hits"]), 1)
        self.assertIn("section_id", sres["hits"][0])

        # 4. Blind-test isolation in dynamic exam paper & Course Pack v2 export/import
        sc_c, _ = self._req("POST", "/api/courses/create", {"name": "盲测隔离测试课", "semester": "2026 测试"})
        self.assertEqual(sc_c, 200)
        with self.srv.db.conn() as c:
            q_norm = {
                "id": "q-iso-norm", "course": "盲测隔离测试课", "topic": "总览",
                "type": "choice", "difficulty": "basic", "blind_test": False,
                "prompt": "普通题", "options": ["A", "B", "C", "D"], "answer_index": 0, "explanation": "ok",
            }
            q_blind = {
                "id": "q-iso-blind", "course": "盲测隔离测试课", "topic": "总览",
                "type": "choice", "difficulty": "exam", "blind_test": True,
                "prompt": "严格盲测题", "options": ["A", "B", "C", "D"], "answer_index": 1, "explanation": "secret",
            }
            for qobj in (q_norm, q_blind):
                c.execute(
                    """INSERT INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (qobj["id"], qobj["course"], qobj["topic"], qobj["type"], qobj["difficulty"],
                     1 if qobj["blind_test"] else 0, json.dumps(qobj, ensure_ascii=False),
                     trainer_app.canonical_hash(qobj), trainer_app.now_iso()),
                )
        sc_tr, _ = self._req("POST", "/api/transcripts/create", {
            "course": "盲测隔离测试课",
            "title": "第 1 讲 导论",
            "topic": "总览",
            "content_md": "## 一、导论\n\n[00:01:00] 课程包导出讲义测试。",
        })
        self.assertEqual(sc_tr, 200)

        sc_p, paper_past = self._req("GET", "/api/exam-paper?course=" + urllib.parse.quote("盲测隔离测试课") + "&kind=past")
        self.assertEqual(sc_p, 200)
        past_qs = [q for sec in paper_past["sections"] for q in sec["questions"]]
        self.assertFalse(any(q["id"] == "q-iso-blind" for q in past_qs))
        self.assertTrue(any(q["id"] == "q-iso-norm" for q in past_qs))

        sc_pb, paper_blind = self._req("GET", "/api/exam-paper?course=" + urllib.parse.quote("盲测隔离测试课") + "&kind=blind")
        self.assertEqual(sc_pb, 200)
        blind_qs = [q for sec in paper_blind["sections"] for q in sec["questions"]]
        self.assertTrue(any(q["id"] == "q-iso-blind" for q in blind_qs))
        self.assertFalse(any(q["id"] == "q-iso-norm" for q in blind_qs))

        sc_pk, pack = self._req("GET", "/api/courses/export-pack?course=" + urllib.parse.quote("盲测隔离测试课"))
        self.assertEqual(sc_pk, 200)
        self.assertEqual(pack.get("pack_version"), 2)
        self.assertFalse(any(q["id"] == "q-iso-blind" for q in pack["questions"]))
        self.assertEqual(len(pack.get("transcripts") or []), 1)

        sc_dc, _ = self._req("POST", "/api/courses/delete", {"name": "盲测隔离测试课"})
        self.assertEqual(sc_dc, 200)
        sc_ip, imp = self._req("POST", "/api/courses/import-pack", pack)
        self.assertEqual(sc_ip, 200)
        self.assertEqual(imp["transcripts"], 1)

    def test_17_lecture_deck_ondemand_render_and_upload(self) -> None:
        import base64
        import fitz

        orig_user_dir = trainer_app.USER_DATA_DIR
        trainer_app.USER_DATA_DIR = Path(self.tmpdir.name) / "user_data"
        trainer_app.USER_DATA_DIR.mkdir(parents=True, exist_ok=True)
        try:
            # 1. Upload a synthetic 3-page PDF deck bound to a custom transcript
            sc_tr, cr = self._req("POST", "/api/transcripts/create", {
                "course": "认知心理学",
                "title": "第 99 讲 课件按需渲染测试",
                "topic": "绪论与研究方法",
                "content_md": "## 一、导论（PPT 第 01–02 页）\n\n测试正文。\n\n## 二、机制（PPT 第 03 页）\n\n详细说明。",
            })
            self.assertEqual(sc_tr, 200)
            tid = cr["id"]

            # Before upload, deck reports available=False cleanly (HTTP 200)
            sc0, d0 = self._req("GET", f"/api/transcript/deck?id={tid}")
            self.assertEqual(sc0, 200)
            self.assertFalse(d0["available"])

            doc = fitz.open()
            for idx, txt in enumerate(["Slide 1: Intro Overview", "Slide 2: Dual Pathway Model", "Slide 3: Working Memory"]):
                pg = doc.new_page(width=640, height=360)
                pg.insert_text((40, 80), txt)
            pdf_bytes = doc.tobytes()
            doc.close()

            sc_up, up = self._req("POST", "/api/transcript/deck/upload", {
                "transcript_id": tid,
                "filename": "custom_lecture_99.pdf",
                "content_b64": base64.b64encode(pdf_bytes).decode("ascii"),
            })
            self.assertEqual(sc_up, 200)
            self.assertTrue(up["ok"])
            self.assertEqual(up["page_count"], 3)
            self.assertIn("Slide 2", up["pages"][1]["title"])

            # 2. Metadata endpoint returns all 3 pages
            sc_m, dm = self._req("GET", f"/api/transcript/deck?id={tid}")
            self.assertEqual(sc_m, 200)
            self.assertTrue(dm["available"])
            self.assertEqual(dm["page_count"], 3)

            # 3. On-demand WebP/JPEG rendering for both thumb and hd + disk cache hit
            for quality in ("thumb", "hd"):
                with urllib.request.urlopen(
                    f"{self.base_url}/api/transcript/slide?id={tid}&page=2&w={quality}", timeout=10
                ) as resp:
                    self.assertEqual(resp.status, 200)
                    ctype = resp.headers.get("Content-Type", "")
                    self.assertTrue(ctype in ("image/webp", "image/jpeg"))
                    img_bytes = resp.read()
                    self.assertGreater(len(img_bytes), 500)

            # Out-of-range page cleanly returns 404
            sc_oob, _ = self._req("GET", f"/api/transcript/slide?id={tid}&page=99&w=thumb")
            self.assertEqual(sc_oob, 404)

            # 4. Slide text extraction returns actual text for AI Study Canvas
            sc_tx, stx = self._req("GET", f"/api/transcript/slide-text?id={tid}&page=2")
            self.assertEqual(sc_tx, 200)
            self.assertIn("Dual Pathway Model", stx["text"])
        finally:
            trainer_app.USER_DATA_DIR = orig_user_dir

    def test_18_senior_vault_endpoint(self) -> None:
        sc, sv = self._req("GET", "/api/senior-vault")
        self.assertEqual(sc, 200)
        self.assertGreaterEqual(sv.get("schema_version", 0), 2)
        self.assertEqual(len(sv.get("mindmaps") or []), 14)
        self.assertEqual(len(sv.get("fill_drills") or []), 131)
        self.assertGreaterEqual(len(sv.get("def_cards") or []), 200)
        self.assertGreaterEqual(len(sv.get("formula_cards") or []), 8)
        self.assertEqual(len(sv.get("guides") or []), 4)
        self.assertGreaterEqual(len(sv.get("errata") or []), 5)

        # Verify smart wrap-merging, structured hierarchy & KaTeX repair in Note13 Ch3
        note13 = next(g for g in sv["guides"] if g["id"] == "guide-psy-note13")
        self.assertEqual(note13.get("pdf_doc_id"), "guide-psy-note13")
        ch3 = next(c for c in note13["chapters"] if "第三章" in c["title"])
        self.assertGreaterEqual(ch3.get("page_start", 0), 2)
        ch3_items = ch3["sections"][0].get("items") or []
        self.assertTrue(any(it.get("kind") == "group" for it in ch3_items))
        self.assertTrue(any("操作定义：无数次测量结果的平均值" in it.get("body", "") for it in ch3_items))
        self.assertTrue(any("S_X^2 = S_T^2 + S_E^2" in it.get("body", "") for it in ch3_items))

        # Verify on-demand HD WebP PDF page rendering for original senior PDFs
        sc_m, meta = self._req("GET", "/api/senior-doc/meta?doc_id=guide-psy-note13")
        self.assertEqual(sc_m, 200)
        self.assertTrue(meta["available"])
        self.assertEqual(meta["page_count"], 13)
        with urllib.request.urlopen(
            f"{self.base_url}/api/senior-doc/page?doc_id=guide-psy-note13&page=3&w=hd", timeout=15
        ) as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn(resp.headers.get("Content-Type", ""), ("image/webp", "image/jpeg"))
            self.assertGreater(len(resp.read()), 2000)


if __name__ == "__main__":
    unittest.main()
