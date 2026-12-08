#!/usr/bin/env python3
"""Zero-dependency Python 3.12 + SQLite backend for ZJU Psychology 20-Day Exam Trainer."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import ai_client

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DIST_DIR = BASE_DIR / "frontend" / "dist"
STATIC_DIR = BASE_DIR / "static"
DEFAULT_DB = DATA_DIR / "trainer.db"
MAX_BODY_BYTES = 5 * 1024 * 1024  # 5 MB

SECRET_FIELDS = {"answer_index", "reference_answer", "rubric", "explanation", "accepted_synonyms", "calc_steps"}
VALID_TYPES = {"choice", "short", "fill", "judge"}


def now_iso() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def today_iso() -> str:
    return dt.date.today().isoformat()


def normalize_fill(s: str) -> str:
    s = (s or "").strip().lower()
    s = re.sub(r"[\s，,。\.；;：:（）()\-—]+", "", s)
    return s


def canonical_hash(q: dict) -> str:
    payload = json.dumps(q, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def strip_secrets(q: dict) -> dict:
    return {k: v for k, v in q.items() if k not in SECRET_FIELDS}


def validate_question_dict(q: dict) -> str | None:
    if not isinstance(q, dict):
        return "Question must be an object"
    for req in ("id", "course", "topic", "type", "prompt", "explanation", "source"):
        val = q.get(req)
        if not val or (isinstance(val, str) and not val.strip()):
            return f"Missing required field '{req}' in {q.get('id', '?')}"
    qtype = q["type"]
    if qtype not in VALID_TYPES:
        return f"Invalid type '{qtype}' in {q['id']}"
    src = q["source"]
    if not isinstance(src, dict) or not (src.get("kind") or "").strip() or not (src.get("reference") or "").strip():
        return f"Invalid source object in {q['id']}"
    if qtype in ("choice", "judge"):
        opts = q.get("options")
        ai = q.get("answer_index")
        if not isinstance(opts, list) or len(opts) < 2:
            return f"Invalid options in {q['id']}"
        if not isinstance(ai, int) or isinstance(ai, bool) or not (0 <= ai < len(opts)):
            return f"Invalid answer_index in {q['id']}"
    elif qtype == "short":
        if not (q.get("reference_answer") or "").strip():
            return f"Missing reference_answer in {q['id']}"
        rubric = q.get("rubric")
        if not isinstance(rubric, list) or len(rubric) == 0:
            return f"Missing rubric in {q['id']}"
    elif qtype == "fill":
        if not (q.get("reference_answer") or "").strip():
            return f"Missing reference_answer in {q['id']}"
    return None


class TrainerDB:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()
        self._seed_initial_data()

    def conn(self) -> sqlite3.Connection:
        c = sqlite3.connect(str(self.db_path), timeout=30.0)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys = ON")
        return c

    def _init_schema(self) -> None:
        with self.conn() as c:
            c.executescript(
                """
                CREATE TABLE IF NOT EXISTS questions (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    type TEXT NOT NULL,
                    difficulty TEXT NOT NULL DEFAULT 'basic',
                    blind_test INTEGER NOT NULL DEFAULT 0,
                    payload_json TEXT NOT NULL,
                    content_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS micro_lessons (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    day_assigned INTEGER NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS glossary (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    zh TEXT NOT NULL,
                    en TEXT NOT NULL,
                    abbr TEXT NOT NULL DEFAULT '',
                    payload_json TEXT NOT NULL,
                    mastery_state TEXT NOT NULL DEFAULT 'unseen'
                );
                CREATE TABLE IF NOT EXISTS attempts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    question_id TEXT NOT NULL,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    is_first_attempt INTEGER NOT NULL,
                    is_correct INTEGER NOT NULL,
                    score REAL NOT NULL,
                    max_score REAL NOT NULL,
                    user_answer TEXT NOT NULL DEFAULT '',
                    checked_rubric_json TEXT NOT NULL DEFAULT '[]',
                    mode TEXT NOT NULL DEFAULT 'practice',
                    attempted_day TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS wrong_queue (
                    question_id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    wrong_count INTEGER NOT NULL DEFAULT 1,
                    added_at TEXT NOT NULL,
                    last_wrong_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS topic_mastery (
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    first_correct_day TEXT NOT NULL DEFAULT '',
                    distinct_correct_ids_json TEXT NOT NULL DEFAULT '[]',
                    status TEXT NOT NULL DEFAULT 'unseen',
                    PRIMARY KEY (course, topic)
                );
                CREATE TABLE IF NOT EXISTS plan_progress (
                    day_num INTEGER NOT NULL,
                    slot_idx INTEGER NOT NULL,
                    done INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (day_num, slot_idx)
                );
                CREATE TABLE IF NOT EXISTS import_snapshots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    label TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    question_count INTEGER NOT NULL,
                    snapshot_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS srs_cards (
                    item_type TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    ease REAL NOT NULL DEFAULT 2.5,
                    interval_days REAL NOT NULL DEFAULT 0.0,
                    reps INTEGER NOT NULL DEFAULT 0,
                    due_at TEXT NOT NULL,
                    last_rating INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (item_type, item_id)
                );
                CREATE TABLE IF NOT EXISTS starred_items (
                    item_type TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    course TEXT NOT NULL,
                    title TEXT NOT NULL,
                    snippet TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (item_type, item_id)
                );
                CREATE TABLE IF NOT EXISTS sync_blobs (
                    code TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )

    def _seed_initial_data(self) -> None:
        with self.conn() as c:
            q_cnt = c.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
            if q_cnt == 0 and (DATA_DIR / "seed.json").exists():
                seed = json.loads((DATA_DIR / "seed.json").read_text(encoding="utf-8"))
                qs = seed.get("questions") or []
                now = now_iso()
                for q in qs:
                    c.execute(
                        """INSERT INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            q["id"], q["course"], q["topic"], q["type"],
                            q.get("difficulty") or "basic",
                            1 if q.get("blind_test") else 0,
                            json.dumps(q, ensure_ascii=False),
                            canonical_hash(q),
                            now,
                        ),
                    )
                c.execute(
                    "INSERT INTO import_snapshots (label, created_at, question_count, snapshot_json) VALUES (?, ?, ?, ?)",
                    ("初始审定正式题库 v1", now, len(qs), json.dumps(qs, ensure_ascii=False)),
                )

            ml_cnt = c.execute("SELECT COUNT(*) FROM micro_lessons").fetchone()[0]
            if ml_cnt == 0 and (DATA_DIR / "micro_lessons.json").exists():
                mls = json.loads((DATA_DIR / "micro_lessons.json").read_text(encoding="utf-8"))
                for m in mls:
                    c.execute(
                        "INSERT INTO micro_lessons (id, course, topic, day_assigned, payload_json) VALUES (?, ?, ?, ?, ?)",
                        (m["id"], m["course"], m["topic"], int(m.get("day_assigned", 1)), json.dumps(m, ensure_ascii=False)),
                    )
                    c.execute(
                        "INSERT OR IGNORE INTO topic_mastery (course, topic) VALUES (?, ?)",
                        (m["course"], m["topic"]),
                    )

            gl_cnt = c.execute("SELECT COUNT(*) FROM glossary").fetchone()[0]
            if gl_cnt == 0 and (DATA_DIR / "glossary.json").exists():
                gls = json.loads((DATA_DIR / "glossary.json").read_text(encoding="utf-8"))
                for g in gls:
                    c.execute(
                        "INSERT INTO glossary (id, course, topic, zh, en, abbr, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (g["id"], g["course"], g["topic"], g["zh"], g["en"], g.get("abbr", ""), json.dumps(g, ensure_ascii=False)),
                    )

    def get_micro_lesson(self, course: str, topic: str) -> dict | None:
        with self.conn() as c:
            row = c.execute(
                "SELECT payload_json FROM micro_lessons WHERE course=? AND topic=?", (course, topic)
            ).fetchone()
            return json.loads(row["payload_json"]) if row else None

    def get_overview(self) -> dict:
        with self.conn() as c:
            courses = ["认知心理学", "发展心理学", "心理测量"]
            course_stats = []
            for course in courses:
                total_q = c.execute("SELECT COUNT(*) FROM questions WHERE course=? AND blind_test=0", (course,)).fetchone()[0]
                blind_q = c.execute("SELECT COUNT(*) FROM questions WHERE course=? AND blind_test=1", (course,)).fetchone()[0]
                practiced_q = c.execute(
                    """SELECT COUNT(DISTINCT a.question_id) FROM attempts a
                       JOIN questions q ON a.question_id = q.id
                       WHERE a.course=? AND q.blind_test=0""",
                    (course,),
                ).fetchone()[0]
                wrong_due = c.execute("SELECT COUNT(*) FROM wrong_queue WHERE course=?", (course,)).fetchone()[0]
                first_tot = c.execute(
                    "SELECT COUNT(*) FROM attempts WHERE course=? AND is_first_attempt=1", (course,)
                ).fetchone()[0]
                first_ok = c.execute(
                    "SELECT COUNT(*) FROM attempts WHERE course=? AND is_first_attempt=1 AND is_correct=1", (course,)
                ).fetchone()[0]
                retest_tot = c.execute(
                    "SELECT COUNT(*) FROM attempts WHERE course=? AND is_first_attempt=0", (course,)
                ).fetchone()[0]
                retest_ok = c.execute(
                    "SELECT COUNT(*) FROM attempts WHERE course=? AND is_first_attempt=0 AND is_correct=1", (course,)
                ).fetchone()[0]
                mastered_topics = c.execute(
                    "SELECT COUNT(*) FROM topic_mastery WHERE course=? AND status='mastered'", (course,)
                ).fetchone()[0]
                total_topics = c.execute(
                    "SELECT COUNT(*) FROM micro_lessons WHERE course=?", (course,)
                ).fetchone()[0]

                course_stats.append({
                    "course": course,
                    "total_questions": total_q,
                    "blind_questions": blind_q,
                    "practiced_questions": practiced_q,
                    "wrong_due": wrong_due,
                    "first_accuracy": round(first_ok / first_tot * 100, 1) if first_tot else 0.0,
                    "first_total": first_tot,
                    "retest_accuracy": round(retest_ok / retest_tot * 100, 1) if retest_tot else 0.0,
                    "retest_total": retest_tot,
                    "mastered_topics": mastered_topics,
                    "total_topics": total_topics,
                })

            topics_rows = c.execute(
                """SELECT m.course, m.topic, m.day_assigned, m.payload_json,
                          COALESCE(tm.status, 'unseen') AS mastery_status,
                          COALESCE(tm.first_correct_day, '') AS first_correct_day,
                          COALESCE(tm.distinct_correct_ids_json, '[]') AS distinct_correct_ids_json
                   FROM micro_lessons m
                   LEFT JOIN topic_mastery tm ON m.course = tm.course AND m.topic = tm.topic
                   ORDER BY m.day_assigned, m.id"""
            ).fetchall()

            topic_heatmap = []
            for r in topics_rows:
                ml = json.loads(r["payload_json"])
                wrong_cnt = c.execute(
                    "SELECT COUNT(*) FROM wrong_queue WHERE course=? AND topic=?", (r["course"], r["topic"])
                ).fetchone()[0]
                topic_heatmap.append({
                    "course": r["course"],
                    "topic": r["topic"],
                    "day_assigned": r["day_assigned"],
                    "exam_priority": ml.get("exam_priority", "核心必考"),
                    "status": r["mastery_status"],
                    "wrong_due": wrong_cnt,
                    "distinct_correct_count": len(json.loads(r["distinct_correct_ids_json"])),
                })

            plan_done = [
                {"day_num": r["day_num"], "slot_idx": r["slot_idx"], "done": bool(r["done"])}
                for r in c.execute("SELECT day_num, slot_idx, done FROM plan_progress").fetchall()
            ]
            total_practiced_unique = c.execute("SELECT COUNT(DISTINCT question_id) FROM attempts").fetchone()[0]
            total_wrong_due = c.execute("SELECT COUNT(*) FROM wrong_queue").fetchone()[0]
            return {
                "courses": course_stats,
                "topic_heatmap": topic_heatmap,
                "plan_progress": plan_done,
                "total_practiced_unique": total_practiced_unique,
                "total_wrong_due": total_wrong_due,
            }

    def next_question(self, course: str = "", topic: str = "", mode: str = "practice") -> dict | None:
        with self.conn() as c:
            where = []
            params: list = []
            if course and course != "全部":
                where.append("q.course = ?")
                params.append(course)
            if topic:
                where.append("q.topic = ?")
                params.append(topic)

            if mode == "blind":
                where.append("q.blind_test = 1")
                wsql = "WHERE " + " AND ".join(where)
                # Prefer unattempted blind questions first
                row = c.execute(
                    f"""SELECT q.payload_json FROM questions q {wsql}
                        ORDER BY (SELECT COUNT(*) FROM attempts a WHERE a.question_id = q.id) ASC, q.id ASC
                        LIMIT 1""",
                    params,
                ).fetchone()
                return strip_secrets(json.loads(row["payload_json"])) if row else None

            # Strict blind test isolation for all non-blind modes
            where.append("q.blind_test = 0")
            wsql = "WHERE " + " AND ".join(where)

            if mode == "review":
                row = c.execute(
                    f"""SELECT q.payload_json FROM wrong_queue w
                        JOIN questions q ON w.question_id = q.id
                        {wsql}
                        ORDER BY w.last_wrong_at ASC, w.wrong_count DESC
                        LIMIT 1""",
                    params,
                ).fetchone()
                return strip_secrets(json.loads(row["payload_json"])) if row else None

            # Priority 1: Due wrong questions in scope (unless learn mode explicitly wants unattempted first)
            if mode == "practice":
                row = c.execute(
                    f"""SELECT q.payload_json FROM wrong_queue w
                        JOIN questions q ON w.question_id = q.id
                        {wsql}
                        ORDER BY w.last_wrong_at ASC
                        LIMIT 1""",
                    params,
                ).fetchone()
                if row:
                    return strip_secrets(json.loads(row["payload_json"]))

            # Priority 2: Unattempted questions
            row = c.execute(
                f"""SELECT q.payload_json FROM questions q
                    {wsql} AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.question_id = q.id)
                    ORDER BY CASE q.difficulty WHEN 'basic' THEN 1 WHEN 'transfer' THEN 2 ELSE 3 END, q.id ASC
                    LIMIT 1""",
                params,
            ).fetchone()
            if row:
                return strip_secrets(json.loads(row["payload_json"]))

            # Priority 3: Least recently attempted question
            row = c.execute(
                f"""SELECT q.payload_json FROM questions q
                    {wsql}
                    ORDER BY (SELECT COALESCE(MAX(a.id), 0) FROM attempts a WHERE a.question_id = q.id) ASC, q.id ASC
                    LIMIT 1""",
                params,
            ).fetchone()
            return strip_secrets(json.loads(row["payload_json"])) if row else None

    def get_variant(self, course: str, topic: str, exclude_id: str) -> dict | None:
        with self.conn() as c:
            row = c.execute(
                """SELECT q.payload_json FROM questions q
                   WHERE q.course=? AND q.topic=? AND q.id != ? AND q.blind_test=0
                   ORDER BY (SELECT COUNT(*) FROM attempts a WHERE a.question_id = q.id) ASC, q.id ASC
                   LIMIT 1""",
                (course, topic, exclude_id),
            ).fetchone()
            return strip_secrets(json.loads(row["payload_json"])) if row else None

    def _record_outcome(
        self,
        c: sqlite3.Connection,
        q: dict,
        is_correct: bool,
        score: float,
        max_score: float,
        user_answer: str,
        checked_rubric: list[int],
        mode: str,
        attempt_day: str,
    ) -> dict:
        qid = q["id"]
        course = q["course"]
        topic = q["topic"]
        now = now_iso()

        prev_cnt = c.execute("SELECT COUNT(*) FROM attempts WHERE question_id=?", (qid,)).fetchone()[0]
        is_first = 1 if prev_cnt == 0 else 0

        c.execute(
            """INSERT INTO attempts (question_id, course, topic, is_first_attempt, is_correct, score, max_score, user_answer, checked_rubric_json, mode, attempted_day, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (qid, course, topic, is_first, 1 if is_correct else 0, score, max_score, user_answer, json.dumps(checked_rubric), mode, attempt_day, now),
        )

        # Wrong queue update
        if not is_correct:
            existing_w = c.execute("SELECT wrong_count FROM wrong_queue WHERE question_id=?", (qid,)).fetchone()
            if existing_w:
                c.execute(
                    "UPDATE wrong_queue SET wrong_count = wrong_count + 1, last_wrong_at = ? WHERE question_id = ?",
                    (now, qid),
                )
            else:
                c.execute(
                    "INSERT INTO wrong_queue (question_id, course, topic, wrong_count, added_at, last_wrong_at) VALUES (?, ?, ?, 1, ?, ?)",
                    (qid, course, topic, now, now),
                )
        else:
            c.execute("DELETE FROM wrong_queue WHERE question_id=?", (qid,))

        # Topic mastery update:
        # Mastered ONLY if >= 2 distinct independent questions answered correctly AND at least one on a later calendar day than first_correct_day!
        tm = c.execute("SELECT * FROM topic_mastery WHERE course=? AND topic=?", (course, topic)).fetchone()
        if tm:
            first_day = tm["first_correct_day"]
            distinct_ids = set(json.loads(tm["distinct_correct_ids_json"]))
            status = tm["status"]
        else:
            first_day = ""
            distinct_ids = set()
            status = "unseen"

        if not is_correct:
            if status != "mastered":
                status = "needs_review"
        else:
            distinct_ids.add(qid)
            if not first_day:
                first_day = attempt_day
            if len(distinct_ids) >= 2 and attempt_day > first_day:
                status = "mastered"
            elif status != "mastered":
                status = "practicing"

        c.execute(
            """INSERT INTO topic_mastery (course, topic, first_correct_day, distinct_correct_ids_json, status)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(course, topic) DO UPDATE SET
                 first_correct_day = excluded.first_correct_day,
                 distinct_correct_ids_json = excluded.distinct_correct_ids_json,
                 status = excluded.status""",
            (course, topic, first_day, json.dumps(sorted(distinct_ids)), status),
        )
        return {"is_first_attempt": bool(is_first), "mastery_status": status, "distinct_correct": len(distinct_ids)}

    def submit_answer(self, body: dict) -> tuple[int, dict]:
        qid = body.get("question_id")
        if not qid:
            return 400, {"error": "Missing question_id"}
        mode = body.get("mode", "practice")
        attempt_day = body.get("simulated_day") or today_iso()

        with self.conn() as c:
            row = c.execute("SELECT payload_json FROM questions WHERE id=?", (qid,)).fetchone()
            if not row:
                return 404, {"error": f"Question not found: {qid}"}
            q = json.loads(row["payload_json"])
            qtype = q["type"]
            ml = self.get_micro_lesson(q["course"], q["topic"])

            if qtype == "short":
                # Enter self-grading step without recording mastery yet
                return 200, {
                    "question_id": qid,
                    "type": "short",
                    "needs_self_grade": True,
                    "user_answer": str(body.get("answer") or ""),
                    "reference_answer": q["reference_answer"],
                    "rubric": q.get("rubric") or [],
                    "accepted_synonyms": q.get("accepted_synonyms") or [],
                    "calc_steps": q.get("calc_steps") or [],
                    "explanation": q["explanation"],
                    "source": q["source"],
                    "micro_lesson": ml,
                }

            ans = body.get("answer")
            is_correct = False
            if qtype in ("choice", "judge"):
                try:
                    is_correct = int(ans) == int(q["answer_index"])
                except (TypeError, ValueError):
                    return 400, {"error": "Invalid choice/judge answer index"}
                user_ans_str = str(ans)
            elif qtype == "fill":
                user_ans_str = str(ans or "").strip()
                norm_u = normalize_fill(user_ans_str)
                candidates = [q["reference_answer"]] + list(q.get("accepted_synonyms") or [])
                is_correct = bool(norm_u) and any(norm_u == normalize_fill(cand) for cand in candidates)
            else:
                return 400, {"error": f"Unsupported type {qtype}"}

            meta = self._record_outcome(
                c, q, is_correct=is_correct, score=1.0 if is_correct else 0.0, max_score=1.0,
                user_answer=user_ans_str, checked_rubric=[], mode=mode, attempt_day=attempt_day,
            )
            return 200, {
                "question_id": qid,
                "type": qtype,
                "needs_self_grade": False,
                "is_correct": is_correct,
                "answer_index": q.get("answer_index"),
                "reference_answer": q.get("reference_answer"),
                "accepted_synonyms": q.get("accepted_synonyms") or [],
                "explanation": q["explanation"],
                "source": q["source"],
                "micro_lesson": ml if not is_correct else None,
                **meta,
            }

    def submit_self_grade(self, body: dict) -> tuple[int, dict]:
        qid = body.get("question_id")
        checked = body.get("checked_indices")
        if not qid or not isinstance(checked, list):
            return 400, {"error": "Missing question_id or checked_indices"}
        mode = body.get("mode", "practice")
        attempt_day = body.get("simulated_day") or today_iso()
        user_answer = str(body.get("user_answer") or "")

        with self.conn() as c:
            row = c.execute("SELECT payload_json FROM questions WHERE id=?", (qid,)).fetchone()
            if not row:
                return 404, {"error": f"Question not found: {qid}"}
            q = json.loads(row["payload_json"])
            rubric = q.get("rubric") or []
            max_score = float(len(rubric)) if rubric else 1.0
            valid_checked = sorted({int(i) for i in checked if isinstance(i, int) and 0 <= i < len(rubric)})
            score = float(len(valid_checked))
            is_correct = score >= max_score
            meta = self._record_outcome(
                c, q, is_correct=is_correct, score=score, max_score=max_score,
                user_answer=user_answer, checked_rubric=valid_checked, mode=mode, attempt_day=attempt_day,
            )
            ml = self.get_micro_lesson(q["course"], q["topic"]) if not is_correct else None
            return 200, {
                "question_id": qid,
                "score": score,
                "max_score": max_score,
                "is_correct": is_correct,
                "checked_indices": valid_checked,
                "micro_lesson": ml,
                **meta,
            }

    def import_bank(self, body: dict) -> tuple[int, dict]:
        if not isinstance(body, dict) or body.get("schema_version") != 1:
            return 400, {"error": "Invalid schema_version (must be 1)"}
        items = body.get("questions")
        if not isinstance(items, list) or len(items) == 0:
            return 400, {"error": "questions must be a non-empty list"}

        # Pre-validate ALL items before touching DB (transactional all-or-nothing)
        for idx, q in enumerate(items):
            err = validate_question_dict(q)
            if err:
                return 400, {"error": f"Validation failed at item #{idx}: {err}"}

        now = now_iso()
        added = duplicate = conflict = 0
        conflict_ids: list[str] = []

        with self.conn() as c:
            # Save pre-import snapshot for rollback
            cur_rows = c.execute("SELECT payload_json FROM questions ORDER BY id").fetchall()
            cur_qs = [json.loads(r["payload_json"]) for r in cur_rows]
            c.execute(
                "INSERT INTO import_snapshots (label, created_at, question_count, snapshot_json) VALUES (?, ?, ?, ?)",
                (f"导入前快照 ({len(items)} 题包)", now, len(cur_qs), json.dumps(cur_qs, ensure_ascii=False)),
            )

            for q in items:
                qid = q["id"]
                h = canonical_hash(q)
                existing = c.execute("SELECT content_hash FROM questions WHERE id=?", (qid,)).fetchone()
                if existing:
                    if existing["content_hash"] == h:
                        duplicate += 1
                    else:
                        conflict += 1
                        conflict_ids.append(qid)
                    continue
                c.execute(
                    """INSERT INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        qid, q["course"], q["topic"], q["type"],
                        q.get("difficulty") or q.get("level") or q.get("tier") or "basic",
                        1 if q.get("blind_test") else 0,
                        json.dumps(q, ensure_ascii=False),
                        h,
                        now,
                    ),
                )
                c.execute("INSERT OR IGNORE INTO topic_mastery (course, topic) VALUES (?, ?)", (q["course"], q["topic"]))
                added += 1

        return 200, {
            "added": added,
            "duplicate": duplicate,
            "conflict": conflict,
            "conflict_ids": conflict_ids,
            "failed": 0,
        }

    def rollback_snapshot(self, snapshot_id: int) -> tuple[int, dict]:
        with self.conn() as c:
            row = c.execute("SELECT * FROM import_snapshots WHERE id=?", (snapshot_id,)).fetchone()
            if not row:
                return 404, {"error": f"Snapshot {snapshot_id} not found"}
            qs = json.loads(row["snapshot_json"])
            now = now_iso()
            c.execute("DELETE FROM questions")
            for q in qs:
                c.execute(
                    """INSERT INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        q["id"], q["course"], q["topic"], q["type"],
                        q.get("difficulty") or "basic",
                        1 if q.get("blind_test") else 0,
                        json.dumps(q, ensure_ascii=False),
                        canonical_hash(q),
                        now,
                    ),
                )
            return 200, {"restored_snapshot_id": snapshot_id, "question_count": len(qs)}

    def review_srs(self, item_type: str, item_id: str, rating: int) -> dict:
        rating = max(1, min(4, int(rating)))
        now = dt.datetime.now()
        now_s = now.isoformat(timespec="seconds")
        with self.conn() as c:
            row = c.execute(
                "SELECT ease, interval_days, reps FROM srs_cards WHERE item_type=? AND item_id=?",
                (item_type, item_id),
            ).fetchone()
            ease = float(row["ease"]) if row else 2.5
            interval = float(row["interval_days"]) if row else 0.0
            reps = int(row["reps"]) if row else 0

            if rating == 1:
                reps = 0
                interval = 0.007  # ~10 min
                ease = max(1.3, round(ease - 0.2, 2))
                due_dt = now + dt.timedelta(minutes=10)
            elif rating == 2:
                reps = max(1, reps)
                interval = 1.0
                ease = max(1.3, round(ease - 0.15, 2))
                due_dt = now + dt.timedelta(days=1)
            elif rating == 3:
                reps += 1
                interval = 3.0 if reps <= 1 else round(max(1.0, interval) * ease, 2)
                due_dt = now + dt.timedelta(days=interval)
            else:
                reps += 1
                interval = 7.0 if reps <= 1 else round(max(2.0, interval) * ease * 1.3, 2)
                ease = min(3.0, round(ease + 0.1, 2))
                due_dt = now + dt.timedelta(days=interval)

            due_s = due_dt.isoformat(timespec="seconds")
            c.execute(
                """INSERT OR REPLACE INTO srs_cards (item_type, item_id, ease, interval_days, reps, due_at, last_rating, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (item_type, item_id, ease, interval, reps, due_s, rating, now_s),
            )
            if item_type == "glossary":
                new_state = "known" if rating >= 3 else "learning"
                c.execute("UPDATE glossary SET mastery_state=? WHERE id=?", (new_state, item_id))
            return {
                "item_type": item_type,
                "item_id": item_id,
                "rating": rating,
                "ease": ease,
                "interval_days": interval,
                "reps": reps,
                "due_at": due_s,
            }

    def get_srs_due(self) -> dict:
        now_s = now_iso()
        with self.conn() as c:
            due_rows = c.execute(
                "SELECT * FROM srs_cards WHERE due_at <= ? ORDER BY due_at ASC LIMIT 40",
                (now_s,),
            ).fetchall()
            due_glossary = []
            due_questions = []
            for r in due_rows:
                if r["item_type"] == "glossary":
                    grow = c.execute("SELECT payload_json, mastery_state FROM glossary WHERE id=?", (r["item_id"],)).fetchone()
                    if grow:
                        g = json.loads(grow["payload_json"])
                        g["mastery_state"] = grow["mastery_state"]
                        g["due_at"] = r["due_at"]
                        g["last_rating"] = r["last_rating"]
                        due_glossary.append(g)
                elif r["item_type"] == "question":
                    qrow = c.execute("SELECT payload_json FROM questions WHERE id=? AND blind_test=0", (r["item_id"],)).fetchone()
                    if qrow:
                        q = strip_secrets(json.loads(qrow["payload_json"]))
                        q["due_at"] = r["due_at"]
                        due_questions.append(q)
            # Also include active wrong_queue questions that aren't already listed
            wq_rows = c.execute(
                """SELECT q.payload_json FROM wrong_queue w JOIN questions q ON w.question_id=q.id
                   WHERE q.blind_test=0 ORDER BY w.last_wrong_at DESC LIMIT 10"""
            ).fetchall()
            seen_q = {q["id"] for q in due_questions}
            for wr in wq_rows:
                q = strip_secrets(json.loads(wr["payload_json"]))
                if q["id"] not in seen_q:
                    due_questions.append(q)
                    seen_q.add(q["id"])
            # Also include 'learning' glossary terms if SRS due list is small
            seen_g = {g["id"] for g in due_glossary}
            if len(due_glossary) < 10:
                lrows = c.execute("SELECT payload_json, mastery_state FROM glossary WHERE mastery_state='learning' LIMIT 10").fetchall()
                for lr in lrows:
                    g = json.loads(lr["payload_json"])
                    if g["id"] not in seen_g:
                        g["mastery_state"] = lr["mastery_state"]
                        due_glossary.append(g)
                        seen_g.add(g["id"])
            return {
                "due_questions": due_questions[:15],
                "due_glossary": due_glossary[:15],
                "counts": {"questions": len(due_questions), "glossary": len(due_glossary)},
                "total_due": len(due_questions) + len(due_glossary),
            }

    def export_progress_bundle(self) -> dict:
        with self.conn() as c:
            plan = [dict(r) for r in c.execute("SELECT day_num, slot_idx, done FROM plan_progress").fetchall()]
            gl = [dict(r) for r in c.execute("SELECT id, mastery_state FROM glossary WHERE mastery_state != 'unseen'").fetchall()]
            wq = [dict(r) for r in c.execute("SELECT question_id, wrong_count, last_wrong_at FROM wrong_queue").fetchall()]
            srs = [dict(r) for r in c.execute("SELECT item_type, item_id, ease, interval_days, reps, due_at, last_rating, updated_at FROM srs_cards").fetchall()]
            stars = [dict(r) for r in c.execute("SELECT item_type, item_id, course, title, snippet, created_at FROM starred_items").fetchall()]
        return {
            "plan_progress": plan,
            "glossary_mastery": gl,
            "wrong_queue": wq,
            "srs_cards": srs,
            "starred_items": stars,
        }

    def restore_progress_bundle(self, bundle: dict) -> dict:
        now_s = now_iso()
        with self.conn() as c:
            for p in bundle.get("plan_progress") or []:
                c.execute(
                    "INSERT OR REPLACE INTO plan_progress (day_num, slot_idx, done, updated_at) VALUES (?, ?, ?, ?)",
                    (int(p["day_num"]), int(p["slot_idx"]), 1 if p.get("done") else 0, now_s),
                )
            for g in bundle.get("glossary_mastery") or []:
                if g.get("mastery_state") in ("unseen", "learning", "known"):
                    c.execute("UPDATE glossary SET mastery_state=? WHERE id=?", (g["mastery_state"], g["id"]))
            for s in bundle.get("srs_cards") or []:
                c.execute(
                    """INSERT OR REPLACE INTO srs_cards (item_type, item_id, ease, interval_days, reps, due_at, last_rating, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        s["item_type"], s["item_id"], float(s.get("ease", 2.5)),
                        float(s.get("interval_days", 0.0)), int(s.get("reps", 0)),
                        s.get("due_at", now_s), int(s.get("last_rating", 0)), s.get("updated_at", now_s),
                    ),
                )
            for st in bundle.get("starred_items") or []:
                c.execute(
                    """INSERT OR REPLACE INTO starred_items (item_type, item_id, course, title, snippet, created_at)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (st["item_type"], st["item_id"], st.get("course", ""), st.get("title", ""), st.get("snippet", ""), st.get("created_at", now_s)),
                )
        return {"ok": True}


class TrainerHandler(BaseHTTPRequestHandler):
    server_version = "ZjuPsychTrainer/1.0"

    def log_message(self, format: str, *args) -> None:
        # Quiet clean stdout logging
        pass

    def _send_json(self, code: int, payload: dict | list) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _check_same_origin(self) -> bool:
        raw_host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or ""
        host = raw_host.split(",")[0].strip().split(":")[0].lower()
        origin = self.headers.get("Origin")
        referer = self.headers.get("Referer")
        if origin:
            oh = (urlparse(origin).hostname or "").lower()
            return oh == host or (oh in ("127.0.0.1", "localhost") and host in ("127.0.0.1", "localhost"))
        if referer:
            rh = (urlparse(referer).hostname or "").lower()
            return rh == host or (rh in ("127.0.0.1", "localhost") and host in ("127.0.0.1", "localhost"))
        return True  # Non-browser API clients (e.g. unittest / curl) without Origin/Referer

    def _read_json_body(self) -> tuple[int, dict | None]:
        cl = self.headers.get("Content-Length")
        try:
            length = int(cl or "0")
        except ValueError:
            return 400, None
        if length > MAX_BODY_BYTES:
            return 413, None
        if length <= 0:
            return 200, {}
        raw = self.rfile.read(length)
        if len(raw) > MAX_BODY_BYTES:
            return 413, None
        try:
            return 200, json.loads(raw.decode("utf-8"))
        except Exception:
            return 400, None

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        db: TrainerDB = self.server.db  # type: ignore[attr-defined]

        if path == "/api/health":
            with db.conn() as c:
                cnt = c.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
            return self._send_json(200, {"status": "ok", "questions": cnt})

        if path == "/api/past-exams":
            arc_file = DATA_DIR / "past_exams_archive.json"
            arc_data = json.loads(arc_file.read_text(encoding="utf-8")) if arc_file.exists() else {"archives": [], "topic_hits": {}}
            past_kinds = {"历史题面", "回忆题整理", "根据旧题改编"}
            with db.conn() as c:
                rows = c.execute("SELECT payload_json FROM questions WHERE blind_test=0 ORDER BY course, id").fetchall()
            past_qs = []
            topic_hits: dict[str, int] = {}
            for r in rows:
                q = json.loads(r["payload_json"])
                kind = (q.get("source") or {}).get("kind", "")
                if kind in past_kinds:
                    past_qs.append(strip_secrets(q))
                    key = f"{q['course']}::{q['topic']}"
                    topic_hits[key] = topic_hits.get(key, 0) + 1
            return self._send_json(200, {
                "archives": arc_data.get("archives", []),
                "questions": past_qs,
                "topic_hits": topic_hits or arc_data.get("topic_hits", {}),
                "stats": {
                    "archive_count": len(arc_data.get("archives", [])),
                    "real_question_count": len(past_qs),
                    "total_images": arc_data.get("total_images", sum(a.get("image_count", 0) for a in arc_data.get("archives", []))),
                },
            })

        if path == "/api/progress/export":
            return self._send_json(200, db.export_progress_bundle())

        if path == "/api/cheatsheets":
            cs_file = DATA_DIR / "cheatsheets.json"
            data = json.loads(cs_file.read_text(encoding="utf-8")) if cs_file.exists() else {}
            return self._send_json(200, data)

        if path == "/api/srs/due":
            return self._send_json(200, db.get_srs_due())

        if path == "/api/stars":
            with db.conn() as c:
                rows = c.execute("SELECT * FROM starred_items ORDER BY created_at DESC").fetchall()
            return self._send_json(200, [dict(r) for r in rows])

        if path == "/api/sync/pull":
            code = ((qs.get("code") or [""])[0]).strip().upper()
            if not code:
                return self._send_json(400, {"error": "Missing sync code"})
            with db.conn() as c:
                row = c.execute("SELECT payload_json, updated_at FROM sync_blobs WHERE code=?", (code,)).fetchone()
            if not row:
                return self._send_json(404, {"error": f"同步码 {code} 不存在或已过期"})
            bundle = json.loads(row["payload_json"])
            db.restore_progress_bundle(bundle)
            return self._send_json(200, {"ok": True, "code": code, "updated_at": row["updated_at"], "bundle": bundle})

        if path == "/api/ai/status":
            _, src = ai_client.resolve_api_key()
            return self._send_json(200, {
                "server_key_configured": src == "server",
                "default_model": ai_client.DEFAULT_MODEL,
                "supported_models": ai_client.SUPPORTED_MODELS,
            })

        if path == "/api/overview":
            return self._send_json(200, db.get_overview())

        if path == "/api/micro-lessons":
            with db.conn() as c:
                rows = c.execute("SELECT payload_json FROM micro_lessons ORDER BY day_assigned, id").fetchall()
            return self._send_json(200, [json.loads(r["payload_json"]) for r in rows])

        if path == "/api/micro-lesson":
            course = (qs.get("course") or [""])[0]
            topic = (qs.get("topic") or [""])[0]
            ml = db.get_micro_lesson(course, topic)
            return self._send_json(200 if ml else 404, ml or {"error": "Not found"})

        if path == "/api/glossary":
            with db.conn() as c:
                rows = c.execute("SELECT payload_json, mastery_state FROM glossary ORDER BY id").fetchall()
            out = []
            for r in rows:
                g = json.loads(r["payload_json"])
                g["mastery_state"] = r["mastery_state"]
                out.append(g)
            return self._send_json(200, out)

        if path == "/api/slides":
            cat_file = DATA_DIR / "slides_catalog.json"
            data = json.loads(cat_file.read_text(encoding="utf-8")) if cat_file.exists() else []
            return self._send_json(200, data)

        if path == "/api/next-question":
            course = (qs.get("course") or [""])[0]
            topic = (qs.get("topic") or [""])[0]
            mode = (qs.get("mode") or ["practice"])[0]
            q = db.next_question(course=course, topic=topic, mode=mode)
            return self._send_json(200, {"question": q})

        if path == "/api/variant":
            course = (qs.get("course") or [""])[0]
            topic = (qs.get("topic") or [""])[0]
            exclude_id = (qs.get("exclude_id") or [""])[0]
            q = db.get_variant(course, topic, exclude_id)
            return self._send_json(200, {"question": q})

        if path == "/api/wrong-queue":
            with db.conn() as c:
                rows = c.execute(
                    """SELECT w.question_id, w.course, w.topic, w.wrong_count, w.last_wrong_at, q.payload_json
                       FROM wrong_queue w JOIN questions q ON w.question_id = q.id
                       ORDER BY w.last_wrong_at DESC"""
                ).fetchall()
            items = []
            for r in rows:
                q = strip_secrets(json.loads(r["payload_json"]))
                items.append({
                    "question_id": r["question_id"],
                    "course": r["course"],
                    "topic": r["topic"],
                    "wrong_count": r["wrong_count"],
                    "last_wrong_at": r["last_wrong_at"],
                    "question": q,
                })
            return self._send_json(200, {"items": items})

        if path == "/api/exam-paper":
            course = (qs.get("course") or ["认知心理学"])[0]
            kind = (qs.get("kind") or ["past"])[0]
            papers = json.loads((DATA_DIR / "exam_papers.json").read_text(encoding="utf-8"))
            paper = next((p for p in papers if p["course"] == course and p["kind"] == kind), None)
            if not paper:
                return self._send_json(404, {"error": "Exam paper not found"})
            with db.conn() as c:
                q_map = {}
                for r in c.execute("SELECT id, payload_json FROM questions WHERE course=?", (course,)).fetchall():
                    q_map[r["id"]] = strip_secrets(json.loads(r["payload_json"]))
            enriched_sections = []
            for sec in paper["sections"]:
                enriched_sections.append({
                    **sec,
                    "questions": [q_map[qid] for qid in sec["question_ids"] if qid in q_map],
                })
            return self._send_json(200, {**paper, "sections": enriched_sections})

        if path == "/api/admin/export":
            with db.conn() as c:
                rows = c.execute("SELECT payload_json FROM questions ORDER BY id").fetchall()
            return self._send_json(200, {"schema_version": 1, "questions": [json.loads(r["payload_json"]) for r in rows]})

        if path == "/api/admin/sample":
            sample_p = DATA_DIR / "seed.json"
            data = json.loads(sample_p.read_text(encoding="utf-8"))
            return self._send_json(200, {"schema_version": 1, "questions": data["questions"][:6]})

        if path == "/api/admin/snapshots":
            with db.conn() as c:
                rows = c.execute(
                    "SELECT id, label, created_at, question_count FROM import_snapshots ORDER BY id DESC"
                ).fetchall()
            return self._send_json(200, [dict(r) for r in rows])

        # Static slides: /static/...
        if path.startswith("/static/"):
            rel = path[len("/static/"):].lstrip("/")
            target = (STATIC_DIR / rel).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            return self._serve_file(target)

        # Built React SPA: frontend/dist/
        rel = path.lstrip("/") or "index.html"
        target = (DIST_DIR / rel).resolve()
        if str(target).startswith(str(DIST_DIR.resolve())) and target.is_file():
            return self._serve_file(target)
        # SPA fallback
        idx_file = DIST_DIR / "index.html"
        if idx_file.is_file():
            return self._serve_file(idx_file)
        self.send_error(HTTPStatus.NOT_FOUND, "Frontend dist/ not built yet.")

    def do_POST(self) -> None:
        if not self._check_same_origin():
            try:
                n = int(self.headers.get("Content-Length") or "0")
                if 0 < n <= 65536:
                    self.rfile.read(n)
            except Exception:
                pass
            return self._send_json(403, {"error": "Cross-origin POST forbidden"})
        code, body = self._read_json_body()
        if code != 200 or body is None:
            return self._send_json(code, {"error": "Payload too large" if code == 413 else "Invalid JSON body"})

        path = urlparse(self.path).path
        db: TrainerDB = self.server.db  # type: ignore[attr-defined]

        if path == "/api/submit":
            sc, res = db.submit_answer(body)
            return self._send_json(sc, res)

        if path == "/api/self-grade":
            sc, res = db.submit_self_grade(body)
            return self._send_json(sc, res)

        if path == "/api/plan/toggle":
            day_num = int(body.get("day_num", 1))
            slot_idx = int(body.get("slot_idx", 0))
            done = 1 if body.get("done") else 0
            with db.conn() as c:
                c.execute(
                    """INSERT INTO plan_progress (day_num, slot_idx, done, updated_at) VALUES (?, ?, ?, ?)
                       ON CONFLICT(day_num, slot_idx) DO UPDATE SET done=excluded.done, updated_at=excluded.updated_at""",
                    (day_num, slot_idx, done, now_iso()),
                )
            return self._send_json(200, {"ok": True, "day_num": day_num, "slot_idx": slot_idx, "done": bool(done)})

        if path == "/api/glossary/mark":
            gid = body.get("id")
            state = body.get("mastery_state", "known")
            if state not in ("unseen", "learning", "known"):
                return self._send_json(400, {"error": "Invalid mastery_state"})
            with db.conn() as c:
                c.execute("UPDATE glossary SET mastery_state=? WHERE id=?", (state, gid))
            return self._send_json(200, {"ok": True, "id": gid, "mastery_state": state})

        if path == "/api/exam-submit":
            # Grade all objective items in one pass and return secrets for all exam items
            answers = body.get("answers") or {}
            qids = body.get("question_ids") or []
            attempt_day = body.get("simulated_day") or today_iso()
            results = []
            with db.conn() as c:
                for qid in qids:
                    row = c.execute("SELECT payload_json FROM questions WHERE id=?", (qid,)).fetchone()
                    if not row:
                        continue
                    q = json.loads(row["payload_json"])
                    ans = answers.get(qid)
                    if q["type"] in ("choice", "judge"):
                        ok = ans is not None and str(ans) != "" and int(ans) == int(q["answer_index"])
                        db._record_outcome(c, q, ok, 1.0 if ok else 0.0, 1.0, str(ans or ""), [], "exam", attempt_day)
                        results.append({
                            "question_id": qid, "type": q["type"], "topic": q["topic"],
                            "is_correct": ok, "answer_index": q["answer_index"],
                            "explanation": q["explanation"], "source": q["source"],
                        })
                    elif q["type"] == "fill":
                        u = str(ans or "").strip()
                        cands = [q["reference_answer"]] + list(q.get("accepted_synonyms") or [])
                        ok = bool(normalize_fill(u)) and any(normalize_fill(u) == normalize_fill(x) for x in cands)
                        db._record_outcome(c, q, ok, 1.0 if ok else 0.0, 1.0, u, [], "exam", attempt_day)
                        results.append({
                            "question_id": qid, "type": "fill", "topic": q["topic"],
                            "is_correct": ok, "reference_answer": q["reference_answer"],
                            "explanation": q["explanation"], "source": q["source"],
                        })
                    else:
                        results.append({
                            "question_id": qid, "type": "short", "topic": q["topic"],
                            "needs_self_grade": True, "user_answer": str(ans or ""),
                            "reference_answer": q["reference_answer"], "rubric": q.get("rubric") or [],
                            "accepted_synonyms": q.get("accepted_synonyms") or [],
                            "calc_steps": q.get("calc_steps") or [],
                            "explanation": q["explanation"], "source": q["source"],
                        })
            return self._send_json(200, {"results": results})

        if path == "/api/progress/restore":
            return self._send_json(200, db.restore_progress_bundle(body))

        if path == "/api/srs/review":
            itype = str(body.get("item_type") or "")
            iid = str(body.get("item_id") or "")
            rating = int(body.get("rating", 3))
            if itype not in ("question", "glossary") or not iid:
                return self._send_json(400, {"error": "Invalid item_type or item_id"})
            return self._send_json(200, db.review_srs(itype, iid, rating))

        if path == "/api/star/toggle":
            itype = str(body.get("item_type") or "")
            iid = str(body.get("item_id") or "")
            if not itype or not iid:
                return self._send_json(400, {"error": "Missing item_type or item_id"})
            with db.conn() as c:
                exists = c.execute("SELECT 1 FROM starred_items WHERE item_type=? AND item_id=?", (itype, iid)).fetchone()
                if exists:
                    c.execute("DELETE FROM starred_items WHERE item_type=? AND item_id=?", (itype, iid))
                    return self._send_json(200, {"starred": False})
                c.execute(
                    """INSERT INTO starred_items (item_type, item_id, course, title, snippet, created_at)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (itype, iid, str(body.get("course") or ""), str(body.get("title") or iid), str(body.get("snippet") or "")[:240], now_iso()),
                )
                return self._send_json(200, {"starred": True})

        if path == "/api/sync/push":
            req_code = str(body.get("code") or "").strip().upper()
            code = req_code if re.fullmatch(r"[A-Z0-9]{4,12}", req_code) else ("PSY" + secrets.token_hex(2).upper())
            bundle = db.export_progress_bundle()
            now_s = now_iso()
            with db.conn() as c:
                c.execute(
                    "INSERT OR REPLACE INTO sync_blobs (code, payload_json, updated_at) VALUES (?, ?, ?)",
                    (code, json.dumps(bundle, ensure_ascii=False), now_s),
                )
            return self._send_json(200, {"ok": True, "code": code, "updated_at": now_s})

        if path == "/api/ai/chat":
            api_key, key_src = ai_client.resolve_api_key(self.headers.get("X-Gemini-Api-Key"))
            if not api_key:
                return self._send_json(400, {"error": "尚未配置 Gemini API Key。请在右上角「设置」中粘贴你的 Gemini Key，或在 Render 环境变量中设置 GEMINI_API_KEY。"})
            msg = str(body.get("message") or "").strip()
            if not msg:
                return self._send_json(400, {"error": "请输入要提问的内容"})
            ctx = str(body.get("context") or "").strip()
            full_input = f"【学生当前正在学习的页面上下文】\n{ctx}\n\n【学生提问】\n{msg}" if ctx else msg
            res = ai_client.call_gemini(
                api_key=api_key,
                user_input=full_input,
                model=body.get("model"),
                previous_interaction_id=body.get("previous_interaction_id") or None,
                base_url=self.headers.get("X-Gemini-Base-Url") or None,
            )
            if not res.get("ok"):
                return self._send_json(int(res.get("status", 502)), {"error": res.get("error", "AI 调用失败")})
            return self._send_json(200, {
                "reply": res["text"],
                "interaction_id": res["interaction_id"],
                "model": res["model"],
                "key_source": key_src,
            })

        if path == "/api/ai/grade":
            api_key, _ = ai_client.resolve_api_key(self.headers.get("X-Gemini-Api-Key"))
            if not api_key:
                return self._send_json(400, {"error": "请先配置 Gemini API Key 再使用智能批改"})
            qid = str(body.get("question_id") or "")
            user_ans = str(body.get("user_answer") or "").strip()
            if not qid or not user_ans:
                return self._send_json(400, {"error": "缺少题目 ID 或学生答案"})
            with db.conn() as c:
                row = c.execute("SELECT payload_json FROM questions WHERE id=?", (qid,)).fetchone()
            if not row:
                return self._send_json(404, {"error": "题目不存在"})
            q = json.loads(row["payload_json"])
            rubric = q.get("rubric") or []
            grade_prompt = (
                f"请严格按以下浙大期末主观题采分点批改学生作答，并**仅返回一个合法 JSON 对象**（不要额外寒暄）：\n"
                f"题目：{q['prompt']}\n"
                f"参考答案：{q.get('reference_answer', '')}\n"
                f"采分点列表（从 0 开始编号）：{json.dumps(rubric, ensure_ascii=False)}\n"
                f"学生作答：{user_ans}\n\n"
                f"返回 JSON 格式：\n"
                f'{{"matched_indices": [命中的采分点整数索引], "score": 命中数, "max_score": {max(1, len(rubric))}, '
                f'"feedback": "2句精准点评", "missing_keywords": ["漏掉的核心术语或要点"], "upgrade_sentence": "补上这句话即可拿满分"}}'
            )
            res = ai_client.call_gemini(api_key=api_key, user_input=grade_prompt, model=body.get("model"))
            if not res.get("ok"):
                return self._send_json(int(res.get("status", 502)), {"error": res.get("error", "AI 批改失败")})
            parsed = ai_client.parse_json_block(res["text"])
            if not parsed:
                return self._send_json(200, {
                    "matched_indices": [],
                    "score": 0,
                    "max_score": max(1, len(rubric)),
                    "feedback": res["text"],
                    "missing_keywords": [],
                    "upgrade_sentence": "",
                })
            matched = [int(i) for i in (parsed.get("matched_indices") or []) if isinstance(i, int) and 0 <= i < len(rubric)]
            return self._send_json(200, {
                "matched_indices": matched,
                "score": len(matched),
                "max_score": max(1, len(rubric)),
                "feedback": str(parsed.get("feedback") or ""),
                "missing_keywords": list(parsed.get("missing_keywords") or []),
                "upgrade_sentence": str(parsed.get("upgrade_sentence") or ""),
            })

        if path == "/api/ai/generate-variant":
            api_key, _ = ai_client.resolve_api_key(self.headers.get("X-Gemini-Api-Key"))
            if not api_key:
                return self._send_json(400, {"error": "请先配置 Gemini API Key 再生成变式题"})
            course = str(body.get("course") or "认知心理学")
            topic = str(body.get("topic") or "")
            base_prompt = str(body.get("base_prompt") or "")
            vid = f"ai-var-{secrets.token_hex(3)}"
            gen_prompt = (
                f"请为浙大《{course}》考点「{topic}」设计 1 道**全新换情境单选题（schema_version: 1）**。\n"
                f"{'参考母题（请换一个全新实验/生活情境，禁止照抄）：' + base_prompt if base_prompt else ''}\n"
                f"严格只返回一个 JSON 对象：\n"
                f'{{"id": "{vid}", "course": "{course}", "topic": "{topic}", "type": "choice", "difficulty": "transfer", '
                f'"blind_test": false, "prompt": "题干", "options": ["A选项","B选项","C选项","D选项"], '
                f'"answer_index": 0, "explanation": "详细双语解析", '
                f'"source": {{"kind": "依据教材或课件自编", "reference": "Gemini AI 现场变式草稿"}}}}'
            )
            res = ai_client.call_gemini(api_key=api_key, user_input=gen_prompt, model=body.get("model"))
            if not res.get("ok"):
                return self._send_json(int(res.get("status", 502)), {"error": res.get("error", "AI 生成失败")})
            draft = ai_client.parse_json_block(res["text"])
            if not draft:
                return self._send_json(502, {"error": "AI 返回的变式题格式无法解析，请重试"})
            draft["id"] = vid
            draft["course"] = course
            draft["topic"] = topic or draft.get("topic") or "绪论与研究方法"
            draft["blind_test"] = False
            err = validate_question_dict(draft)
            if err:
                return self._send_json(422, {"error": f"生成的变式题未通过 schema 校验：{err}", "draft": draft})
            # Stage to data/drafts/ai_variants.json (never directly pollute formal seed.json)
            drafts_dir = DATA_DIR / "drafts"
            drafts_dir.mkdir(parents=True, exist_ok=True)
            stage_file = drafts_dir / "ai_variants.json"
            existing = json.loads(stage_file.read_text(encoding="utf-8")) if stage_file.exists() else []
            existing.append(draft)
            stage_file.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
            return self._send_json(200, {"ok": True, "draft": draft})

        if path == "/api/admin/import":
            sc, res = db.import_bank(body)
            return self._send_json(sc, res)

        if path == "/api/admin/rollback":
            sid = int(body.get("snapshot_id", 0))
            sc, res = db.rollback_snapshot(sid)
            return self._send_json(sc, res)

        return self._send_json(404, {"error": "Unknown API endpoint"})

    def _serve_file(self, target: Path) -> None:
        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def create_server(host: str = "127.0.0.1", port: int = 8765, db_path: Path = DEFAULT_DB) -> ThreadingHTTPServer:
    srv = ThreadingHTTPServer((host, port), TrainerHandler)
    srv.db = TrainerDB(db_path)  # type: ignore[attr-defined]
    return srv


def main() -> None:
    default_port = int(os.environ.get("PORT") or os.environ.get("PSYCH_PORT") or "8765")
    default_host = os.environ.get("PSYCH_HOST") or ("0.0.0.0" if (os.environ.get("RENDER") or os.environ.get("PORT")) else "127.0.0.1")
    parser = argparse.ArgumentParser(description="ZJU Psychology 20-Day Exam Trainer Server")
    parser.add_argument("--host", default=default_host)
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument("--db", type=Path, default=Path(os.environ.get("PSYCH_DB", str(DEFAULT_DB))))
    args = parser.parse_args()

    srv = create_server(args.host, args.port, args.db)
    print(f"ZJU Psych Trainer listening on http://{args.host}:{args.port} (DB: {args.db})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
