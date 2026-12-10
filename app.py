#!/usr/bin/env python3
"""Zero-dependency Python 3.12 + SQLite backend for ZJU Psychology 20-Day Exam Trainer."""
from __future__ import annotations

import argparse
import base64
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
import deck_engine
import file_ingest
try:
    import video_engine
except Exception:
    video_engine = None  # type: ignore


def _resolve_resource_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent


def _resolve_user_data_dir(resource_root: Path) -> Path:
    env_dir = os.environ.get("UNISPRINT_DATA_DIR")
    if env_dir:
        p = Path(env_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p
    if getattr(sys, "frozen", False):
        p = Path(sys.executable).resolve().parent / "UserData"
        p.mkdir(parents=True, exist_ok=True)
        return p
    return resource_root / "data"


BASE_DIR = _resolve_resource_root()
DATA_DIR = BASE_DIR / "data"
DIST_DIR = BASE_DIR / "frontend" / "dist"
STATIC_DIR = BASE_DIR / "static"
USER_DATA_DIR = _resolve_user_data_dir(BASE_DIR)
USER_UPLOADS_DIR = USER_DATA_DIR / "uploads"
DEFAULT_DB = USER_DATA_DIR / "trainer.db"
MAX_BODY_BYTES = 5 * 1024 * 1024  # 5 MB standard JSON
MAX_INGEST_BYTES = 60 * 1024 * 1024  # 60 MB for PDF/PPTX/DOCX ingestion & lecture decks
APP_VERSION = "2.0.0"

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


def parse_video_url(raw_url: str) -> tuple[str, str]:
    """Return (provider, embed_url) for Bilibili, YouTube, ZJU Classroom, MP4/WebM, or generic link."""
    url = (raw_url or "").strip()
    if not url:
        return "link", ""
    # Bilibili BV id
    m_bv = re.search(r"(BV[0-9A-Za-z]{8,14})", url)
    if m_bv or "bilibili.com" in url.lower():
        bvid = m_bv.group(1) if m_bv else ""
        embed = f"https://player.bilibili.com/player.html?bvid={bvid}&high_quality=1&danmaku=0" if bvid else ""
        return "bilibili", embed
    # YouTube
    m_yt = re.search(r"(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})", url)
    if m_yt:
        vid = m_yt.group(1)
        return "youtube", f"https://www.youtube-nocookie.com/embed/{vid}"
    if "classroom.zju.edu.cn" in url.lower():
        return "link", ""
    if re.search(r"\.(mp4|webm|ogg)(\?.*)?$", url.lower()):
        return "mp4", url
    return "link", ""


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
                CREATE TABLE IF NOT EXISTS courses (
                    id TEXT PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    semester TEXT NOT NULL DEFAULT '2025–2026 秋冬',
                    weight_label TEXT NOT NULL DEFAULT '期末占比 50%',
                    accent TEXT NOT NULL DEFAULT 'mint',
                    subtitle TEXT NOT NULL DEFAULT '',
                    benefit TEXT NOT NULL DEFAULT '',
                    target_score TEXT NOT NULL DEFAULT '85',
                    sort_order INTEGER NOT NULL DEFAULT 10,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS course_videos (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    title TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'link',
                    url TEXT NOT NULL,
                    embed_url TEXT NOT NULL DEFAULT '',
                    duration TEXT NOT NULL DEFAULT '',
                    note TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS custom_past_exams (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    year_label TEXT NOT NULL,
                    title TEXT NOT NULL,
                    structure_summary TEXT NOT NULL DEFAULT '',
                    content TEXT NOT NULL,
                    blocks_json TEXT NOT NULL DEFAULT '[]',
                    images_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS custom_slides (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS lecture_transcripts (
                    id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    lecture_no INTEGER NOT NULL DEFAULT 0,
                    date_label TEXT NOT NULL DEFAULT '',
                    period_label TEXT NOT NULL DEFAULT '',
                    teacher TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT '理论课',
                    title TEXT NOT NULL,
                    topic TEXT NOT NULL DEFAULT '',
                    topics_json TEXT NOT NULL DEFAULT '[]',
                    summary TEXT NOT NULL DEFAULT '',
                    headings_json TEXT NOT NULL DEFAULT '[]',
                    char_count INTEGER NOT NULL DEFAULT 0,
                    read_minutes INTEGER NOT NULL DEFAULT 5,
                    source_file TEXT NOT NULL DEFAULT '',
                    content_md TEXT NOT NULL,
                    is_custom INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_transcripts_course ON lecture_transcripts(course, lecture_no);
                CREATE TABLE IF NOT EXISTS transcript_notes (
                    id TEXT PRIMARY KEY,
                    client_req_id TEXT UNIQUE,
                    course TEXT NOT NULL,
                    transcript_id TEXT NOT NULL,
                    block_id TEXT NOT NULL DEFAULT '',
                    section_heading TEXT NOT NULL DEFAULT '',
                    timestamp TEXT NOT NULL DEFAULT '',
                    quote_text TEXT NOT NULL,
                    note_text TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL DEFAULT 'amber',
                    card_id TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_notes_transcript ON transcript_notes(transcript_id);

                CREATE TABLE IF NOT EXISTS lecture_decks (
                    transcript_id TEXT PRIMARY KEY,
                    course TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    file_path TEXT NOT NULL,
                    page_count INTEGER NOT NULL DEFAULT 0,
                    page_titles_json TEXT NOT NULL DEFAULT '[]',
                    source_kind TEXT NOT NULL DEFAULT 'builtin',
                    created_at TEXT NOT NULL
                );
                """
            )
            # Safe migration for pre-existing DBs without blocks_json / images_json
            cols = {r[1] for r in c.execute("PRAGMA table_info(custom_past_exams)").fetchall()}
            if "blocks_json" not in cols:
                c.execute("ALTER TABLE custom_past_exams ADD COLUMN blocks_json TEXT NOT NULL DEFAULT '[]'")
            if "images_json" not in cols:
                c.execute("ALTER TABLE custom_past_exams ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'")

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

            c_cnt = c.execute("SELECT COUNT(*) FROM courses").fetchone()[0]
            if c_cnt == 0:
                now = now_iso()
                defaults = [
                    ("crs-cog", "认知心理学", "2025–2026 秋冬", "Day 1–7 · 期末占比 60%", "mint", "记忆 / 注意 / 实验范式", "攻克英文术语卡壳与「6选5 / 4选3」大题骨架，优先抢下最大分值。", "85", 1, now),
                    ("crs-dev", "发展心理学", "2025–2026 秋冬", "Day 8–13 · 期末占比 50%", "coral", "研究设计 / 理论流派 / 毕生发展", "厘清皮亚杰、维果茨基与埃里克森易混阶段，名解填空直接套模板。", "85", 2, now),
                    ("crs-mea", "心理测量", "2025–2026 秋冬", "Day 14–17 · 期末占比 30%", "sky", "CTT / 信效度 / IRT 模型", "交互滑块秒懂 ICC 曲线与分数换算，公式连算题套路一次打通。", "85", 3, now),
                ]
                for row in defaults:
                    c.execute(
                        """INSERT OR IGNORE INTO courses (id, name, semester, weight_label, accent, subtitle, benefit, target_score, sort_order, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        row,
                    )

            # Remove any legacy ZJU classroom entries & refresh curated seed short videos (preserving user-added videos)
            c.execute("DELETE FROM course_videos WHERE provider='zju' OR url LIKE '%classroom.zju.edu.cn%' OR id LIKE 'vid-seed-%'")
            if (DATA_DIR / "videos_seed.json").exists():
                vids = json.loads((DATA_DIR / "videos_seed.json").read_text(encoding="utf-8"))
                now = now_iso()
                for v in vids:
                    c.execute(
                        """INSERT OR REPLACE INTO course_videos (id, course, topic, title, provider, url, embed_url, duration, note, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (v["id"], v["course"], v["topic"], v["title"], v.get("provider", "link"), v["url"], v.get("embed_url", ""), v.get("duration", ""), v.get("note", ""), now),
                    )

            # Seed / refresh built-in proofread classroom lecture transcripts (54 lectures across 3 courses, preserving user uploads)
            tr_file = DATA_DIR / "lecture_transcripts.json"
            if tr_file.exists():
                existing_seed_cnt = c.execute("SELECT COUNT(*) FROM lecture_transcripts WHERE is_custom=0").fetchone()[0]
                if existing_seed_cnt < 54:
                    trs = json.loads(tr_file.read_text(encoding="utf-8"))
                    now = now_iso()
                    for tr in trs:
                        c.execute(
                            """INSERT OR REPLACE INTO lecture_transcripts
                               (id, course, lecture_no, date_label, period_label, teacher, kind, title, topic, topics_json,
                                summary, headings_json, char_count, read_minutes, source_file, content_md, is_custom, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)""",
                            (
                                tr["id"], tr["course"], int(tr.get("lecture_no", 0)),
                                tr.get("date_label", ""), tr.get("period_label", ""), tr.get("teacher", ""),
                                tr.get("kind", "理论课"), tr["title"], tr.get("topic", ""),
                                json.dumps(tr.get("topics") or [], ensure_ascii=False),
                                tr.get("summary", ""),
                                json.dumps(tr.get("headings") or [], ensure_ascii=False),
                                int(tr.get("char_count", len(tr.get("content_md", "")))),
                                int(tr.get("read_minutes", 10)),
                                tr.get("source_file", ""), tr.get("content_md", ""), now,
                            ),
                        )

    def get_micro_lesson(self, course: str, topic: str) -> dict | None:
        with self.conn() as c:
            row = c.execute(
                "SELECT payload_json FROM micro_lessons WHERE course=? AND topic=?", (course, topic)
            ).fetchone()
            return json.loads(row["payload_json"]) if row else None

    def get_overview(self) -> dict:
        with self.conn() as c:
            c_rows = c.execute("SELECT name FROM courses ORDER BY sort_order, created_at").fetchall()
            courses = [r["name"] for r in c_rows] or ["认知心理学", "发展心理学", "心理测量"]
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

    def list_courses(self) -> list[dict]:
        with self.conn() as c:
            rows = c.execute("SELECT * FROM courses ORDER BY sort_order, created_at").fetchall()
            out = []
            for r in rows:
                d = dict(r)
                cname = d["name"]
                d["lesson_count"] = c.execute("SELECT COUNT(*) FROM micro_lessons WHERE course=?", (cname,)).fetchone()[0]
                d["question_count"] = c.execute("SELECT COUNT(*) FROM questions WHERE course=?", (cname,)).fetchone()[0]
                d["glossary_count"] = c.execute("SELECT COUNT(*) FROM glossary WHERE course=?", (cname,)).fetchone()[0]
                d["video_count"] = c.execute("SELECT COUNT(*) FROM course_videos WHERE course=?", (cname,)).fetchone()[0]
                first_ml = c.execute("SELECT topic FROM micro_lessons WHERE course=? ORDER BY day_assigned, id LIMIT 1", (cname,)).fetchone()
                d["first_topic"] = first_ml["topic"] if first_ml else ""
                out.append(d)
            return out

    def create_course(self, body: dict) -> tuple[int, dict]:
        name = str(body.get("name") or "").strip()
        if not name:
            return 400, {"error": "请输入课程名称"}
        semester = str(body.get("semester") or "2026–2027 秋冬").strip()
        accent = str(body.get("accent") or "mint").strip().lower()
        if accent not in ("mint", "coral", "sky", "amber", "rose"):
            accent = "mint"
        weight = str(body.get("weight_label") or "期末占比 50%").strip()
        subtitle = str(body.get("subtitle") or "核心机制 / 真题高频").strip()
        benefit = str(body.get("benefit") or "模块化双语微课、视频课堂与真题变式一站式冲刺。").strip()
        target = str(body.get("target_score") or "85").strip()
        cid = f"crs-{secrets.token_hex(4)}"
        now = now_iso()
        with self.conn() as c:
            exists = c.execute("SELECT 1 FROM courses WHERE name=?", (name,)).fetchone()
            if exists:
                return 409, {"error": f"课程「{name}」已存在"}
            max_ord = c.execute("SELECT COALESCE(MAX(sort_order), 10) FROM courses").fetchone()[0]
            c.execute(
                """INSERT INTO courses (id, name, semester, weight_label, accent, subtitle, benefit, target_score, sort_order, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (cid, name, semester, weight, accent, subtitle, benefit, target, int(max_ord) + 1, now),
            )
            # Optionally seed a welcome starter lesson if requested
            if body.get("create_starter_lesson", True):
                ml_id = f"ml-{secrets.token_hex(4)}"
                topic = str(body.get("starter_topic") or "导论与核心考纲").strip()
                ml_obj = {
                    "id": ml_id,
                    "course": name,
                    "topic": topic,
                    "day_assigned": 1,
                    "exam_priority": "高优先级",
                    "est_minutes": 3,
                    "plain_summary": f"这是《{name}》的起始微课单元。你可以在「课程工坊」中使用 AI 讲义一键建课，或手动粘贴讲义、视频与历年卷。",
                    "bilingual_key_points": ["**核心框架**：先梳理考纲章节与分值分布", "**高分策略**：优先刷历年卷高频题与实验/计算模型"],
                    "confusable_pairs": [],
                    "exam_template": "先给出核心定义（中英双语）→ 列出关键机制/公式 → 举一个经典实例并下结论。",
                    "worked_example": {
                        "prompt": f"请简述《{name}》本单元最核心的研究对象与考试重点。",
                        "analysis_steps": ["1. 写出学科定义与研究对象", "2. 结合课堂重点举出关键概念"],
                        "reference_answer": "可在课程工坊编辑替换为本课程第一道核心母题。",
                        "rubric": ["概念定义准确", "关键机制完整"],
                        "source": "新建课程初始模板",
                    },
                    "interactive_widget_id": None,
                    "slide_ids": [],
                    "source_refs": [f"{semester} · 课程工坊创建"],
                }
                c.execute(
                    "INSERT INTO micro_lessons (id, course, topic, day_assigned, payload_json) VALUES (?, ?, ?, ?, ?)",
                    (ml_id, name, topic, 1, json.dumps(ml_obj, ensure_ascii=False)),
                )
                c.execute("INSERT OR IGNORE INTO topic_mastery (course, topic) VALUES (?, ?)", (name, topic))
        return 200, {"ok": True, "id": cid, "name": name}

    def delete_course(self, name: str) -> tuple[int, dict]:
        if name in ("认知心理学", "发展心理学", "心理测量"):
            return 400, {"error": "内置心理学三科课程受保护，不可删除"}
        with self.conn() as c:
            c.execute("DELETE FROM courses WHERE name=?", (name,))
            c.execute("DELETE FROM micro_lessons WHERE course=?", (name,))
            c.execute("DELETE FROM glossary WHERE course=?", (name,))
            c.execute("DELETE FROM questions WHERE course=?", (name,))
            c.execute("DELETE FROM course_videos WHERE course=?", (name,))
            c.execute("DELETE FROM custom_past_exams WHERE course=?", (name,))
            c.execute("DELETE FROM topic_mastery WHERE course=?", (name,))
        return 200, {"ok": True, "deleted": name}

    def create_micro_lesson(self, body: dict) -> tuple[int, dict]:
        course = str(body.get("course") or "").strip()
        topic = str(body.get("topic") or "").strip()
        if not course or not topic:
            return 400, {"error": "课程名与考点标题不能为空"}
        ml_id = str(body.get("id") or f"ml-{secrets.token_hex(4)}")
        day_assigned = int(body.get("day_assigned", 1))
        kps = body.get("bilingual_key_points") or []
        if isinstance(kps, str):
            kps = [x.strip() for x in kps.splitlines() if x.strip()]
        ml_obj = {
            "id": ml_id,
            "course": course,
            "topic": topic,
            "day_assigned": day_assigned,
            "exam_priority": str(body.get("exam_priority") or "高频必考"),
            "est_minutes": int(body.get("est_minutes", 3)),
            "plain_summary": str(body.get("plain_summary") or "").strip() or f"{topic} 核心大白话机制总结。",
            "bilingual_key_points": kps or ["**核心概念**：请补充得分关键词"],
            "confusable_pairs": body.get("confusable_pairs") or [],
            "exam_template": str(body.get("exam_template") or "定义 + 核心机制 + 典型例证。").strip(),
            "worked_example": body.get("worked_example") or {
                "prompt": f"请结合实例阐述「{topic}」的核心机制。",
                "analysis_steps": ["拆解关键词", "分条作答"],
                "reference_answer": "参考微课核心机制分条作答即可得分。",
                "rubric": ["核心定义准确", "机制逻辑清晰"],
                "source": "课程工坊自建",
            },
            "interactive_widget_id": body.get("interactive_widget_id") or None,
            "slide_ids": body.get("slide_ids") or [],
            "source_refs": body.get("source_refs") or ["课程工坊自定义讲义"],
        }
        with self.conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO micro_lessons (id, course, topic, day_assigned, payload_json) VALUES (?, ?, ?, ?, ?)",
                (ml_id, course, topic, day_assigned, json.dumps(ml_obj, ensure_ascii=False)),
            )
            c.execute("INSERT OR IGNORE INTO topic_mastery (course, topic) VALUES (?, ?)", (course, topic))
        return 200, {"ok": True, "lesson": ml_obj}

    def export_course_pack(self, course: str) -> tuple[int, dict]:
        with self.conn() as c:
            crow = c.execute("SELECT * FROM courses WHERE name=?", (course,)).fetchone()
            if not crow:
                return 404, {"error": f"课程「{course}」不存在"}
            mls = [json.loads(r["payload_json"]) for r in c.execute("SELECT payload_json FROM micro_lessons WHERE course=?", (course,)).fetchall()]
            gls = [json.loads(r["payload_json"]) for r in c.execute("SELECT payload_json FROM glossary WHERE course=?", (course,)).fetchall()]
            qs = [json.loads(r["payload_json"]) for r in c.execute("SELECT payload_json FROM questions WHERE course=? AND blind_test=0", (course,)).fetchall()]
            vids = [dict(r) for r in c.execute("SELECT * FROM course_videos WHERE course=?", (course,)).fetchall()]
            pex = [dict(r) for r in c.execute("SELECT * FROM custom_past_exams WHERE course=?", (course,)).fetchall()]
            trs = [dict(r) for r in c.execute("SELECT * FROM lecture_transcripts WHERE course=?", (course,)).fetchall()]
        return 200, {
            "pack_version": 2,
            "course": dict(crow),
            "micro_lessons": mls,
            "glossary": gls,
            "questions": qs,
            "videos": vids,
            "past_exams": pex,
            "transcripts": trs,
        }

    def import_course_pack(self, body: dict) -> tuple[int, dict]:
        cinfo = body.get("course")
        if not isinstance(cinfo, dict) or not (cinfo.get("name") or "").strip():
            return 400, {"error": "无效课程包：缺少 course.name"}
        cname = cinfo["name"].strip()
        now = now_iso()
        with self.conn() as c:
            c.execute(
                """INSERT OR REPLACE INTO courses (id, name, semester, weight_label, accent, subtitle, benefit, target_score, sort_order, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    cinfo.get("id") or f"crs-{secrets.token_hex(4)}",
                    cname,
                    cinfo.get("semester") or "2026–2027 秋冬",
                    cinfo.get("weight_label") or "期末占比 50%",
                    cinfo.get("accent") or "mint",
                    cinfo.get("subtitle") or "",
                    cinfo.get("benefit") or "",
                    str(cinfo.get("target_score") or "85"),
                    int(cinfo.get("sort_order") or 20),
                    now,
                ),
            )
            ml_n = 0
            for m in body.get("micro_lessons") or []:
                m["course"] = cname
                c.execute(
                    "INSERT OR REPLACE INTO micro_lessons (id, course, topic, day_assigned, payload_json) VALUES (?, ?, ?, ?, ?)",
                    (m.get("id") or f"ml-{secrets.token_hex(4)}", cname, m["topic"], int(m.get("day_assigned", 1)), json.dumps(m, ensure_ascii=False)),
                )
                c.execute("INSERT OR IGNORE INTO topic_mastery (course, topic) VALUES (?, ?)", (cname, m["topic"]))
                ml_n += 1
            gl_n = 0
            for g in body.get("glossary") or []:
                g["course"] = cname
                c.execute(
                    "INSERT OR REPLACE INTO glossary (id, course, topic, zh, en, abbr, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (g.get("id") or f"gl-{secrets.token_hex(4)}", cname, g.get("topic", ""), g["zh"], g.get("en", ""), g.get("abbr", ""), json.dumps(g, ensure_ascii=False)),
                )
                gl_n += 1
            q_n = 0
            for q in body.get("questions") or []:
                q["course"] = cname
                if validate_question_dict(q) is None:
                    c.execute(
                        """INSERT OR IGNORE INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (q["id"], cname, q["topic"], q["type"], q.get("difficulty", "basic"), 1 if q.get("blind_test") else 0, json.dumps(q, ensure_ascii=False), canonical_hash(q), now),
                    )
                    q_n += 1
            v_n = 0
            for v in body.get("videos") or []:
                prov, emb = parse_video_url(v.get("url", ""))
                c.execute(
                    """INSERT OR REPLACE INTO course_videos (id, course, topic, title, provider, url, embed_url, duration, note, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (v.get("id") or f"vid-{secrets.token_hex(4)}", cname, v.get("topic", ""), v["title"], v.get("provider") or prov, v["url"], v.get("embed_url") or emb, v.get("duration", ""), v.get("note", ""), now),
                )
                v_n += 1
            pe_n = 0
            for pe in body.get("past_exams") or []:
                c.execute(
                    """INSERT OR REPLACE INTO custom_past_exams (id, course, year_label, title, structure_summary, content, blocks_json, images_json, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        pe.get("id") or f"pe-{secrets.token_hex(4)}",
                        cname,
                        pe.get("year_label", "自定义历年卷"),
                        pe["title"],
                        pe.get("structure_summary", ""),
                        pe.get("content", ""),
                        pe.get("blocks_json") or "[]",
                        pe.get("images_json") or "[]",
                        now,
                    ),
                )
                pe_n += 1
            tr_n = 0
            for tr in body.get("transcripts") or []:
                if not tr.get("content_md"):
                    continue
                c.execute(
                    """INSERT OR REPLACE INTO lecture_transcripts
                       (id, course, lecture_no, date_label, period_label, teacher, kind, title, topic, topics_json,
                        summary, headings_json, char_count, read_minutes, source_file, content_md, is_custom, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                    (
                        tr.get("id") or f"tr-{secrets.token_hex(4)}",
                        cname,
                        int(tr.get("lecture_no") or (tr_n + 1)),
                        tr.get("date_label", ""),
                        tr.get("period_label", ""),
                        tr.get("teacher", ""),
                        tr.get("kind", "理论课"),
                        tr.get("title", f"第 {tr_n + 1} 讲"),
                        tr.get("topic", ""),
                        tr.get("topics_json") if isinstance(tr.get("topics_json"), str) else json.dumps(tr.get("topics") or [], ensure_ascii=False),
                        tr.get("summary", ""),
                        tr.get("headings_json") if isinstance(tr.get("headings_json"), str) else json.dumps(tr.get("headings") or [], ensure_ascii=False),
                        int(tr.get("char_count") or len(tr.get("content_md", ""))),
                        int(tr.get("read_minutes") or 10),
                        tr.get("source_file", ""),
                        tr["content_md"],
                        now,
                    ),
                )
                tr_n += 1
        return 200, {"ok": True, "course": cname, "micro_lessons": ml_n, "glossary": gl_n, "questions": q_n, "videos": v_n, "past_exams": pe_n, "transcripts": tr_n}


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

    def _read_json_body(self, max_bytes: int = MAX_BODY_BYTES) -> tuple[int, dict | None]:
        cl = self.headers.get("Content-Length")
        try:
            length = int(cl or "0")
        except ValueError:
            return 400, None
        if length > max_bytes:
            return 413, None
        if length <= 0:
            return 200, {}
        raw = self.rfile.read(length)
        if len(raw) > max_bytes:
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

        if path == "/api/runtime":
            is_desktop = bool(os.environ.get("UNISPRINT_DESKTOP") == "1" or getattr(sys, "frozen", False))
            caps = file_ingest.get_capabilities()
            caps["video_gen"] = bool(video_engine and video_engine.is_video_gen_available())
            return self._send_json(200, {
                "is_desktop": is_desktop,
                "app_version": APP_VERSION,
                "data_dir": str(USER_DATA_DIR),
                "capabilities": caps,
            })

        if path == "/api/generated-videos":
            manifest: dict[str, dict] = {}
            gen_meta_file = DATA_DIR / "generated_videos.json"
            meta_map = json.loads(gen_meta_file.read_text(encoding="utf-8")) if gen_meta_file.exists() else {}
            builtin_dir = STATIC_DIR / "videos"
            if builtin_dir.is_dir():
                for mp4 in builtin_dir.glob("*.mp4"):
                    lid = mp4.stem
                    jpg = builtin_dir / f"{lid}.jpg"
                    m = meta_map.get(lid) or {}
                    manifest[lid] = {
                        "id": lid,
                        "url": f"/static/videos/{mp4.name}",
                        "poster": f"/static/videos/{jpg.name}" if jpg.is_file() else "",
                        "duration_sec": m.get("duration_sec", 0),
                        "size_kb": round(mp4.stat().st_size / 1024, 1),
                    }
            user_vid_dir = USER_UPLOADS_DIR / "videos"
            if user_vid_dir.is_dir():
                for mp4 in user_vid_dir.glob("*.mp4"):
                    lid = mp4.stem
                    jpg = user_vid_dir / f"{lid}.jpg"
                    manifest[lid] = {
                        "id": lid,
                        "url": f"/static/user/videos/{mp4.name}",
                        "poster": f"/static/user/videos/{jpg.name}" if jpg.is_file() else "",
                        "duration_sec": 0,
                        "size_kb": round(mp4.stat().st_size / 1024, 1),
                    }
            return self._send_json(200, manifest)

        if path == "/api/past-exams":
            arc_file = DATA_DIR / "past_exams_archive.json"
            arc_data = json.loads(arc_file.read_text(encoding="utf-8")) if arc_file.exists() else {"archives": [], "topic_hits": {}}
            past_kinds = {"历史题面", "回忆题整理", "根据旧题改编"}
            with db.conn() as c:
                rows = c.execute("SELECT payload_json FROM questions WHERE blind_test=0 ORDER BY course, id").fetchall()
                custom_pe = [dict(r) for r in c.execute("SELECT * FROM custom_past_exams ORDER BY created_at DESC").fetchall()]
            merged_archives = list(arc_data.get("archives", []))
            for cp in custom_pe:
                parsed_blocks = []
                parsed_images = []
                try:
                    parsed_blocks = json.loads(cp.get("blocks_json") or "[]")
                    parsed_images = json.loads(cp.get("images_json") or "[]")
                except Exception:
                    pass
                if not parsed_blocks:
                    lines = [ln.strip() for ln in (cp.get("content") or "").splitlines() if ln.strip()]
                    parsed_blocks = [{"type": "heading" if re.match(r"^(一|二|三|四|五|六)、|^\d+[\.、]", ln) else "text", "text": ln} for ln in lines]
                merged_archives.append({
                    "id": cp["id"],
                    "course": cp["course"],
                    "year_label": cp["year_label"],
                    "title": cp["title"],
                    "structure_summary": cp.get("structure_summary") or "课程工坊录入原卷",
                    "highlights": ["自定义历年卷", "支持遮罩背题模式"] + ([f"内嵌 {len(parsed_images)} 张原卷插图"] if parsed_images else []),
                    "char_count": len(cp.get("content") or ""),
                    "image_count": len(parsed_images),
                    "images": parsed_images,
                    "blocks": parsed_blocks,
                    "content": cp.get("content") or "",
                })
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
                "archives": merged_archives,
                "questions": past_qs,
                "topic_hits": topic_hits or arc_data.get("topic_hits", {}),
                "stats": {
                    "archive_count": len(merged_archives),
                    "real_question_count": len(past_qs),
                    "total_images": sum(a.get("image_count", 0) for a in merged_archives),
                },
            })

        if path == "/api/courses":
            return self._send_json(200, db.list_courses())

        if path == "/api/courses/export-pack":
            cname = (qs.get("course") or [""])[0]
            sc, res = db.export_course_pack(cname)
            return self._send_json(sc, res)

        if path == "/api/videos":
            course = (qs.get("course") or [""])[0]
            topic = (qs.get("topic") or [""])[0]
            with db.conn() as c:
                sql = "SELECT * FROM course_videos WHERE 1=1"
                params: list[str] = []
                if course and course != "全部":
                    sql += " AND course=?"
                    params.append(course)
                if topic:
                    sql += " AND topic=?"
                    params.append(topic)
                sql += " ORDER BY created_at DESC"
                rows = c.execute(sql, params).fetchall()
            return self._send_json(200, [dict(r) for r in rows])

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
            sub_status = ai_client.get_chatgpt_sub_status(force_refresh=(qs.get("refresh") == ["1"]))
            default_provider = "chatgpt_sub" if sub_status.get("logged_in") else "gemini"
            return self._send_json(200, {
                "server_key_configured": src == "server",
                "default_provider": default_provider,
                "default_model": ai_client.DEFAULT_MODEL,
                "supported_models": ai_client.SUPPORTED_MODELS,
                "chatgpt_sub_models": ai_client.CHATGPT_SUB_MODELS,
                "chatgpt_sub": sub_status,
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
            with db.conn() as c:
                crows = c.execute("SELECT payload_json FROM custom_slides ORDER BY created_at DESC").fetchall()
            custom_list = [json.loads(r["payload_json"]) for r in crows]
            return self._send_json(200, custom_list + data)

        if path == "/api/senior-vault":
            sv_file = DATA_DIR / "senior_vault.json"
            data = json.loads(sv_file.read_text(encoding="utf-8")) if sv_file.exists() else {}
            return self._send_json(200, data)

        if path == "/api/senior-doc/meta":
            doc_id = (qs.get("doc_id") or [""])[0].strip()
            if not doc_id:
                return self._send_json(400, {"error": "缺少文档 ID"})
            meta = deck_engine.resolve_senior_doc(doc_id, USER_DATA_DIR, DATA_DIR)
            if not meta:
                return self._send_json(200, {
                    "available": False,
                    "doc_id": doc_id,
                    "filename": "",
                    "page_count": 0,
                })
            return self._send_json(200, {
                "available": True,
                "doc_id": meta["doc_id"],
                "filename": meta["filename"],
                "page_count": meta["page_count"],
            })

        if path == "/api/senior-doc/page":
            doc_id = (qs.get("doc_id") or [""])[0].strip()
            p_str = (qs.get("page") or ["1"])[0].strip()
            quality = (qs.get("w") or ["hd"])[0].strip().lower()
            try:
                page_no = int(p_str)
            except ValueError:
                return self._send_json(400, {"error": "页码必须为整数"})
            meta = deck_engine.resolve_senior_doc(doc_id, USER_DATA_DIR, DATA_DIR)
            if not meta:
                return self._send_json(404, {"error": "未找到对应的学长原版 PDF"})
            try:
                img_bytes, mime = deck_engine.render_slide_image(
                    tid=f"senior_{meta['doc_id']}",
                    pdf_path=meta["pdf_path"],
                    page_no=page_no,
                    quality=quality,
                    user_data_dir=USER_DATA_DIR,
                )
            except ValueError as exc:
                return self._send_json(404, {"error": str(exc)})
            except Exception as exc:
                return self._send_json(500, {"error": f"学长原件页渲染失败：{exc}"})
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(img_bytes)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(img_bytes)
            return

        if path == "/api/transcripts":
            course = (qs.get("course") or [""])[0].strip()
            topic = (qs.get("topic") or [""])[0].strip()
            with db.conn() as c:
                if course:
                    rows = c.execute(
                        """SELECT id, course, lecture_no, date_label, period_label, teacher, kind, title, topic,
                                  topics_json, summary, headings_json, char_count, read_minutes, source_file, is_custom
                           FROM lecture_transcripts WHERE course=? ORDER BY lecture_no ASC, created_at ASC""",
                        (course,),
                    ).fetchall()
                else:
                    rows = c.execute(
                        """SELECT id, course, lecture_no, date_label, period_label, teacher, kind, title, topic,
                                  topics_json, summary, headings_json, char_count, read_minutes, source_file, is_custom
                           FROM lecture_transcripts ORDER BY course ASC, lecture_no ASC, created_at ASC"""
                    ).fetchall()
            out = []
            for r in rows:
                topics_list = json.loads(r["topics_json"] or "[]")
                if topic and (topic != r["topic"] and topic not in topics_list):
                    continue
                out.append({
                    "id": r["id"],
                    "course": r["course"],
                    "lecture_no": r["lecture_no"],
                    "date_label": r["date_label"],
                    "period_label": r["period_label"],
                    "teacher": r["teacher"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "topic": r["topic"],
                    "topics": topics_list,
                    "summary": r["summary"],
                    "headings": json.loads(r["headings_json"] or "[]"),
                    "char_count": r["char_count"],
                    "read_minutes": r["read_minutes"],
                    "source_file": r["source_file"],
                    "is_custom": bool(r["is_custom"]),
                })
            return self._send_json(200, out)

        if path == "/api/transcript":
            tid = (qs.get("id") or [""])[0].strip()
            if not tid:
                return self._send_json(400, {"error": "缺少讲义 ID"})
            with db.conn() as c:
                r = c.execute("SELECT * FROM lecture_transcripts WHERE id=?", (tid,)).fetchone()
            if not r:
                return self._send_json(404, {"error": "未找到该堂精校讲义"})
            return self._send_json(200, {
                "id": r["id"],
                "course": r["course"],
                "lecture_no": r["lecture_no"],
                "date_label": r["date_label"],
                "period_label": r["period_label"],
                "teacher": r["teacher"],
                "kind": r["kind"],
                "title": r["title"],
                "topic": r["topic"],
                "topics": json.loads(r["topics_json"] or "[]"),
                "summary": r["summary"],
                "headings": json.loads(r["headings_json"] or "[]"),
                "char_count": r["char_count"],
                "read_minutes": r["read_minutes"],
                "source_file": r["source_file"],
                "is_custom": bool(r["is_custom"]),
                "content_md": r["content_md"],
            })

        if path == "/api/transcript/deck":
            tid = (qs.get("id") or [""])[0].strip()
            if not tid:
                return self._send_json(400, {"error": "缺少讲义 ID"})
            meta = deck_engine.resolve_deck(tid, db, USER_DATA_DIR, DATA_DIR)
            if not meta:
                return self._send_json(200, {
                    "available": False,
                    "transcript_id": tid,
                    "filename": "",
                    "page_count": 0,
                    "pages": [],
                    "source_kind": "",
                })
            return self._send_json(200, {
                "available": True,
                "transcript_id": meta["transcript_id"],
                "filename": meta["filename"],
                "page_count": meta["page_count"],
                "pages": meta["pages"],
                "source_kind": meta["source_kind"],
            })

        if path == "/api/transcript/slide":
            tid = (qs.get("id") or [""])[0].strip()
            p_str = (qs.get("page") or ["1"])[0].strip()
            quality = (qs.get("w") or ["thumb"])[0].strip().lower()
            try:
                page_no = int(p_str)
            except ValueError:
                return self._send_json(400, {"error": "页码必须为整数"})
            meta = deck_engine.resolve_deck(tid, db, USER_DATA_DIR, DATA_DIR)
            if not meta:
                return self._send_json(404, {"error": "该讲暂无本地全量课件 PDF"})
            try:
                img_bytes, mime = deck_engine.render_slide_image(
                    tid=tid,
                    pdf_path=meta["pdf_path"],
                    page_no=page_no,
                    quality=quality,
                    user_data_dir=USER_DATA_DIR,
                )
            except ValueError as exc:
                return self._send_json(404, {"error": str(exc)})
            except Exception as exc:
                return self._send_json(500, {"error": f"课件页渲染失败：{exc}"})
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(img_bytes)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(img_bytes)
            return

        if path == "/api/transcript/slide-text":
            tid = (qs.get("id") or [""])[0].strip()
            p_str = (qs.get("page") or ["1"])[0].strip()
            try:
                page_no = int(p_str)
            except ValueError:
                return self._send_json(400, {"error": "页码必须为整数"})
            meta = deck_engine.resolve_deck(tid, db, USER_DATA_DIR, DATA_DIR)
            if not meta:
                return self._send_json(404, {"error": "该讲暂无本地全量课件 PDF"})
            txt = deck_engine.get_slide_text(tid, meta["pdf_path"], page_no, USER_DATA_DIR, DATA_DIR)
            title = ""
            if 1 <= page_no <= len(meta["pages"]):
                title = meta["pages"][page_no - 1].get("title") or ""
            return self._send_json(200, {
                "transcript_id": tid,
                "page": page_no,
                "page_count": meta["page_count"],
                "title": title,
                "text": txt,
            })

        if path == "/api/transcripts/search":
            q_str = (qs.get("q") or [""])[0].strip()
            course = (qs.get("course") or [""])[0].strip()
            if not q_str:
                return self._send_json(200, {"query": "", "hits": [], "total_lectures": 0})
            q_low = q_str.lower()
            with db.conn() as c:
                if course:
                    rows = c.execute(
                        "SELECT id, course, lecture_no, date_label, teacher, kind, title, topic, content_md FROM lecture_transcripts WHERE course=? ORDER BY lecture_no ASC",
                        (course,),
                    ).fetchall()
                else:
                    rows = c.execute(
                        "SELECT id, course, lecture_no, date_label, teacher, kind, title, topic, content_md FROM lecture_transcripts ORDER BY course ASC, lecture_no ASC"
                    ).fetchall()
            hits = []
            for r in rows:
                md = r["content_md"] or ""
                low = md.lower()
                cnt = low.count(q_low)
                if cnt == 0:
                    continue
                pos = low.find(q_low)
                # Find nearest preceding heading (matching TranscriptsView sec-N index) & timestamp
                before = md[:pos]
                sec_heading = ""
                sec_id = ""
                h_idx = 0
                for m_h in re.finditer(r"^(#{2,3})\s+(.+)$", before, flags=re.M):
                    htxt = m_h.group(2).strip()
                    if htxt == "课程元信息":
                        continue
                    sec_heading = htxt
                    sec_id = f"sec-{h_idx}"
                    h_idx += 1
                ts_matches = re.findall(r"\[(\d{2}:\d{2}:\d{2})\]", before[-500:])
                ts = ts_matches[-1] if ts_matches else ""
                s_start = max(0, pos - 70)
                s_end = min(len(md), pos + len(q_str) + 120)
                snippet = md[s_start:s_end].replace("\n", " ").strip()
                if s_start > 0:
                    snippet = "…" + snippet
                if s_end < len(md):
                    snippet = snippet + "…"
                hits.append({
                    "id": r["id"],
                    "course": r["course"],
                    "lecture_no": r["lecture_no"],
                    "date_label": r["date_label"],
                    "teacher": r["teacher"],
                    "kind": r["kind"],
                    "title": r["title"],
                    "topic": r["topic"],
                    "section_id": sec_id,
                    "section_heading": sec_heading,
                    "timestamp": ts,
                    "snippet": snippet,
                    "match_count": cnt,
                })
            hits.sort(key=lambda x: (-x["match_count"], x["course"], x["lecture_no"]))
            return self._send_json(200, {"query": q_str, "hits": hits[:40], "total_lectures": len(hits)})

        if path == "/api/notes":
            tid = (qs.get("transcript_id") or [""])[0].strip()
            course = (qs.get("course") or [""])[0].strip()
            with db.conn() as c:
                if tid:
                    rows = c.execute(
                        "SELECT * FROM transcript_notes WHERE transcript_id=? ORDER BY created_at DESC", (tid,)
                    ).fetchall()
                elif course:
                    rows = c.execute(
                        "SELECT * FROM transcript_notes WHERE course=? ORDER BY created_at DESC", (course,)
                    ).fetchall()
                else:
                    rows = c.execute("SELECT * FROM transcript_notes ORDER BY created_at DESC LIMIT 200").fetchall()
            return self._send_json(200, [dict(r) for r in rows])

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
            with db.conn() as c:
                q_map = {}
                for r in c.execute("SELECT id, payload_json FROM questions WHERE course=?", (course,)).fetchall():
                    q_map[r["id"]] = strip_secrets(json.loads(r["payload_json"]))
            if not paper:
                # Auto-assemble a dynamic mock exam paper for custom / next-semester courses (strict blind-test isolation!)
                pool = [q for q in q_map.values() if (bool(q.get("blind_test")) if kind == "blind" else not bool(q.get("blind_test")))]
                if not pool:
                    return self._send_json(
                        404,
                        {"error": f"《{course}》暂未积累足够的{'盲测' if kind == 'blind' else ''}模考题，请先在「课程工坊」用 AI 讲义建课或导入题库。"},
                    )
                obj_qs = [q for q in pool if q.get("type") in ("choice", "judge")]
                fill_qs = [q for q in pool if q.get("type") == "fill"]
                short_qs = [q for q in pool if q.get("type") == "short"]
                dyn_sections = []
                if obj_qs:
                    dyn_sections.append({
                        "name": "一、客观选择与判断",
                        "required_count": len(obj_qs),
                        "points_each": 2,
                        "question_ids": [q["id"] for q in obj_qs],
                        "questions": obj_qs,
                    })
                if fill_qs:
                    dyn_sections.append({
                        "name": "二、核心概念填空",
                        "required_count": len(fill_qs),
                        "points_each": 3,
                        "question_ids": [q["id"] for q in fill_qs],
                        "questions": fill_qs,
                    })
                if short_qs:
                    dyn_sections.append({
                        "name": "三、简答与论述",
                        "required_count": len(short_qs),
                        "points_each": 10,
                        "question_ids": [q["id"] for q in short_qs],
                        "questions": short_qs,
                    })
                return self._send_json(200, {
                    "id": f"dyn-{course}-{kind}",
                    "course": course,
                    "kind": kind,
                    "title": f"《{course}》自动组卷{'盲测' if kind == 'blind' else '仿真'}模考（{len(pool)} 题）",
                    "duration_minutes": max(30, min(90, len(pool) * 3)),
                    "sections": dyn_sections,
                })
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

        # User-uploaded slides & past exam figures: /static/user/...
        if path.startswith("/static/user/"):
            rel = path[len("/static/user/"):].lstrip("/")
            USER_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            target = (USER_UPLOADS_DIR / rel).resolve()
            if not str(target).startswith(str(USER_UPLOADS_DIR.resolve())) or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            return self._serve_file(target)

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
        path = urlparse(self.path).path
        max_len = MAX_INGEST_BYTES if path in ("/api/studio/ingest-file", "/api/transcript/deck/upload") else MAX_BODY_BYTES
        code, body = self._read_json_body(max_bytes=max_len)
        if code != 200 or body is None:
            return self._send_json(code, {"error": "Payload too large" if code == 413 else "Invalid JSON body"})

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
            req_provider = str(self.headers.get("X-Ai-Provider") or body.get("provider") or "auto").strip()
            eff_provider = ai_client.resolve_provider(req_provider)
            header_key = self.headers.get("X-Ai-Api-Key") or self.headers.get("X-Gemini-Api-Key")
            api_key, key_src = ai_client.resolve_api_key(header_key)
            if eff_provider == "gemini" and not api_key:
                return self._send_json(400, {"error": "尚未配置 Gemini API Key。你也可以在右上角「设置」中切换为「ChatGPT 订阅额度直连（零 API 费）」。"})
            msg = str(body.get("message") or "").strip()
            if not msg:
                return self._send_json(400, {"error": "请输入要提问的内容"})
            ctx = str(body.get("context") or "").strip()
            full_input = f"【学生当前章节知识档案（优先锚定本校考纲与课件内容）】\n{ctx}\n\n【学生提问】\n{msg}" if ctx else msg
            res = ai_client.call_ai(
                user_input=full_input,
                provider=eff_provider,
                api_key=header_key if eff_provider == "openai_compat" else api_key,
                model=body.get("model"),
                previous_interaction_id=body.get("previous_interaction_id") or None,
                base_url=self.headers.get("X-Ai-Base-Url") or self.headers.get("X-Gemini-Base-Url") or None,
                allow_resume=True,
            )
            if not res.get("ok"):
                return self._send_json(int(res.get("status", 502)), {"error": res.get("error", "AI 调用失败")})
            return self._send_json(200, {
                "reply": res["text"],
                "interaction_id": res.get("interaction_id", ""),
                "model": res.get("model", ""),
                "provider": res.get("provider", eff_provider),
                "reasoning": res.get("reasoning", ""),
                "elapsed_sec": res.get("elapsed_sec", 0),
                "key_source": eff_provider if eff_provider != "gemini" else key_src,
            })

        if path == "/api/ai/chat-stream":
            req_provider = str(self.headers.get("X-Ai-Provider") or body.get("provider") or "auto").strip()
            eff_provider = ai_client.resolve_provider(req_provider)
            header_key = self.headers.get("X-Ai-Api-Key") or self.headers.get("X-Gemini-Api-Key")
            api_key, key_src = ai_client.resolve_api_key(header_key)
            if eff_provider == "gemini" and not api_key:
                return self._send_json(400, {"error": "尚未配置 Gemini API Key。你也可以在右上角「设置」中切换为「ChatGPT 订阅额度直连（零 API 费）」。"})
            msg = str(body.get("message") or "").strip()
            if not msg:
                return self._send_json(400, {"error": "请输入要提问的内容"})
            ctx = str(body.get("context") or "").strip()
            full_input = f"【学生当前章节知识档案（优先锚定本校考纲与课件内容）】\n{ctx}\n\n【学生提问】\n{msg}" if ctx else msg

            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()

            def _emit(payload: dict[str, Any]) -> None:
                chunk = f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(chunk)
                self.wfile.flush()

            try:
                if eff_provider == "chatgpt_sub":
                    for ev in ai_client.stream_chatgpt_sub(
                        user_input=full_input,
                        model=body.get("model"),
                        previous_interaction_id=body.get("previous_interaction_id") or None,
                    ):
                        _emit(ev)
                else:
                    _emit({"type": "status", "message": "正在请求云端模型并组织结构化图表..."})
                    t0 = time.time()
                    res = ai_client.call_ai(
                        user_input=full_input,
                        provider=eff_provider,
                        api_key=header_key if eff_provider == "openai_compat" else api_key,
                        model=body.get("model"),
                        previous_interaction_id=body.get("previous_interaction_id") or None,
                        base_url=self.headers.get("X-Ai-Base-Url") or self.headers.get("X-Gemini-Base-Url") or None,
                        allow_resume=True,
                    )
                    if res.get("ok"):
                        _emit({
                            "type": "done",
                            "reply": res["text"],
                            "interaction_id": res.get("interaction_id", ""),
                            "model": res.get("model", ""),
                            "provider": res.get("provider", eff_provider),
                            "reasoning": res.get("reasoning", ""),
                            "elapsed_sec": round(time.time() - t0, 2),
                            "key_source": eff_provider if eff_provider != "gemini" else key_src,
                        })
                    else:
                        _emit({"type": "error", "error": res.get("error", "AI 调用失败")})
            except BrokenPipeError:
                pass
            except Exception as exc:
                try:
                    _emit({"type": "error", "error": f"流式响应异常：{exc}"})
                except Exception:
                    pass
            return

        if path == "/api/ai/grade":
            req_provider = str(self.headers.get("X-Ai-Provider") or body.get("provider") or "auto").strip()
            eff_provider = ai_client.resolve_provider(req_provider)
            header_key = self.headers.get("X-Ai-Api-Key") or self.headers.get("X-Gemini-Api-Key")
            api_key, _ = ai_client.resolve_api_key(header_key)
            if eff_provider == "gemini" and not api_key:
                return self._send_json(400, {"error": "请先在右下角助教设置中选择「ChatGPT 订阅额度」或配置 Gemini API Key"})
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
            res = ai_client.call_ai(
                user_input=grade_prompt,
                provider=eff_provider,
                api_key=header_key if eff_provider == "openai_compat" else api_key,
                model=body.get("model"),
                base_url=self.headers.get("X-Ai-Base-Url") or self.headers.get("X-Gemini-Base-Url") or None,
                allow_resume=False,
            )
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
            req_provider = str(self.headers.get("X-Ai-Provider") or body.get("provider") or "auto").strip()
            eff_provider = ai_client.resolve_provider(req_provider)
            header_key = self.headers.get("X-Ai-Api-Key") or self.headers.get("X-Gemini-Api-Key")
            api_key, _ = ai_client.resolve_api_key(header_key)
            if eff_provider == "gemini" and not api_key:
                return self._send_json(400, {"error": "请先选择「ChatGPT 订阅额度」或配置 Gemini API Key 再生成变式题"})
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
                f'"source": {{"kind": "依据教材或课件自编", "reference": "AI 现场变式草稿"}}}}'
            )
            res = ai_client.call_ai(
                user_input=gen_prompt,
                provider=eff_provider,
                api_key=header_key if eff_provider == "openai_compat" else api_key,
                model=body.get("model"),
                base_url=self.headers.get("X-Ai-Base-Url") or self.headers.get("X-Gemini-Base-Url") or None,
                allow_resume=False,
            )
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
            # Stage to writable user drafts directory (never directly pollute formal seed.json)
            drafts_dir = USER_DATA_DIR / "drafts"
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

        if path == "/api/courses/create":
            sc, res = db.create_course(body)
            return self._send_json(sc, res)

        if path == "/api/courses/delete":
            sc, res = db.delete_course(str(body.get("name") or ""))
            return self._send_json(sc, res)

        if path == "/api/courses/import-pack":
            sc, res = db.import_course_pack(body)
            return self._send_json(sc, res)

        if path == "/api/lessons/create":
            sc, res = db.create_micro_lesson(body)
            return self._send_json(sc, res)

        if path == "/api/past-exams/create":
            course = str(body.get("course") or "").strip()
            title = str(body.get("title") or "").strip()
            content = str(body.get("content") or "").strip()
            if not course or not title or not content:
                return self._send_json(400, {"error": "请填写课程名、试卷标题与试卷内容"})
            pe_id = f"pe-{secrets.token_hex(4)}"
            with db.conn() as c:
                c.execute(
                    """INSERT INTO custom_past_exams (id, course, year_label, title, structure_summary, content, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (pe_id, course, str(body.get("year_label") or "自定义真题卷").strip(), title, str(body.get("structure_summary") or "自由录入历年卷").strip(), content, now_iso()),
                )
            return self._send_json(200, {"ok": True, "id": pe_id})

        if path == "/api/videos/create":
            course = str(body.get("course") or "").strip()
            topic = str(body.get("topic") or "").strip()
            title = str(body.get("title") or "").strip()
            url = str(body.get("url") or "").strip()
            if not course or not title or not url:
                return self._send_json(400, {"error": "请填写课程、视频标题与视频链接"})
            provider, embed_url = parse_video_url(url)
            vid = f"vid-{secrets.token_hex(4)}"
            with db.conn() as c:
                c.execute(
                    """INSERT INTO course_videos (id, course, topic, title, provider, url, embed_url, duration, note, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (vid, course, topic, title, provider, url, embed_url, str(body.get("duration") or "").strip(), str(body.get("note") or "").strip(), now_iso()),
                )
            return self._send_json(200, {"ok": True, "id": vid, "provider": provider, "embed_url": embed_url})

        if path == "/api/videos/delete":
            vid = str(body.get("id") or "").strip()
            with db.conn() as c:
                c.execute("DELETE FROM course_videos WHERE id=?", (vid,))
            return self._send_json(200, {"ok": True})

        if path == "/api/video/generate":
            if not video_engine or not video_engine.is_video_gen_available():
                return self._send_json(400, {"error": "当前云端精简环境不支持现场渲染视频，请使用 Windows 桌面版 UniSprint Studio 一键生成真人配音 MP4 短视频！"})
            lesson_id = str(body.get("lesson_id") or "").strip()
            course = str(body.get("course") or "").strip()
            topic = str(body.get("topic") or "").strip()
            with db.conn() as c:
                row = None
                if lesson_id:
                    row = c.execute("SELECT payload_json FROM micro_lessons WHERE id=?", (lesson_id,)).fetchone()
                if not row and course and topic:
                    row = c.execute("SELECT payload_json FROM micro_lessons WHERE course=? AND topic=?", (course, topic)).fetchone()
                if not row:
                    return self._send_json(404, {"error": "未找到目标微课单元"})
                ml = json.loads(row["payload_json"])
                crow = c.execute("SELECT accent FROM courses WHERE name=?", (ml["course"],)).fetchone()
                accent = crow["accent"] if crow else "mint"
                c_slides = [json.loads(r["payload_json"]) for r in c.execute("SELECT payload_json FROM custom_slides WHERE course=?", (ml["course"],)).fetchall()]
            cat_file = DATA_DIR / "slides_catalog.json"
            b_slides = json.loads(cat_file.read_text(encoding="utf-8")) if cat_file.exists() else []
            all_slides = c_slides + b_slides
            ml_slides = [
                s for s in all_slides
                if s["id"] in (ml.get("slide_ids") or []) or (s.get("course") == ml["course"] and s.get("topic") == ml["topic"])
            ]
            out_dir = USER_UPLOADS_DIR / "videos"
            out_dir.mkdir(parents=True, exist_ok=True)
            lid = ml["id"]
            out_mp4 = out_dir / f"{lid}.mp4"
            out_jpg = out_dir / f"{lid}.jpg"
            try:
                res = video_engine.render_lesson_video(
                    lesson=ml,
                    slides=ml_slides,
                    out_mp4=out_mp4,
                    out_poster=out_jpg,
                    accent=accent,
                    static_root=STATIC_DIR,
                    user_uploads_root=USER_UPLOADS_DIR,
                )
                return self._send_json(200, {
                    "ok": True,
                    "id": lid,
                    "url": f"/static/user/videos/{lid}.mp4",
                    "poster": f"/static/user/videos/{lid}.jpg",
                    "duration_sec": res["duration_sec"],
                    "size_kb": res["size_kb"],
                })
            except Exception as exc:
                return self._send_json(500, {"error": f"视频渲染失败：{exc}"})

        if path == "/api/desktop/open-data-dir":
            is_desktop = bool(os.environ.get("UNISPRINT_DESKTOP") == "1" or getattr(sys, "frozen", False))
            if not is_desktop:
                return self._send_json(400, {"error": "仅桌面版支持打开本地数据目录"})
            USER_DATA_DIR.mkdir(parents=True, exist_ok=True)
            try:
                if hasattr(os, "startfile"):
                    os.startfile(str(USER_DATA_DIR))  # type: ignore[attr-defined]
            except Exception as exc:
                return self._send_json(500, {"error": str(exc)})
            return self._send_json(200, {"ok": True, "path": str(USER_DATA_DIR)})

        if path == "/api/studio/ingest-file":
            mode = str(body.get("mode") or "lecture").strip()
            course = str(body.get("course") or "").strip()
            filename = str(body.get("filename") or "").strip()
            b64 = str(body.get("content_b64") or "").strip()
            if not course or not filename or not b64:
                return self._send_json(400, {"error": "请先选择课程并拖入有效的 PDF / PPTX / DOCX / TXT 文件"})
            try:
                raw_bytes = base64.b64decode(b64)
            except Exception:
                return self._send_json(400, {"error": "文件内容解码失败"})

            USER_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            try:
                if mode == "past_exam":
                    parsed = file_ingest.ingest_past_exam_file(filename, raw_bytes, course, USER_UPLOADS_DIR)
                    pe_id = f"pe-{secrets.token_hex(4)}"
                    title = str(body.get("title") or Path(filename).stem).strip()
                    year_label = str(body.get("year_label") or "自定义原卷").strip()
                    struct = str(body.get("structure_summary") or f"{parsed['format'].upper()} 自动解析原卷").strip()
                    with db.conn() as c:
                        c.execute(
                            """INSERT INTO custom_past_exams (id, course, year_label, title, structure_summary, content, blocks_json, images_json, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (
                                pe_id, course, year_label, title, struct, parsed["content"],
                                json.dumps(parsed["blocks"], ensure_ascii=False),
                                json.dumps(parsed["images"], ensure_ascii=False),
                                now_iso(),
                            ),
                        )
                    return self._send_json(200, {
                        "ok": True,
                        "mode": "past_exam",
                        "id": pe_id,
                        "title": title,
                        "image_count": parsed["image_count"],
                        "char_count": len(parsed["content"]),
                    })
                else:
                    topic = str(body.get("topic") or Path(filename).stem).strip()
                    parsed = file_ingest.ingest_lecture_file(filename, raw_bytes, course, topic, USER_UPLOADS_DIR)
                    now = now_iso()
                    slide_ids: list[str] = []
                    with db.conn() as c:
                        for sl in parsed["slide_items"]:
                            slide_ids.append(sl["id"])
                            c.execute(
                                "INSERT OR REPLACE INTO custom_slides (id, course, topic, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
                                (sl["id"], course, topic, json.dumps(sl, ensure_ascii=False), now),
                            )
                    created_lesson = None
                    if body.get("auto_create_lesson"):
                        raw_lines = [ln.strip() for ln in parsed["text"].splitlines() if len(ln.strip()) >= 8 and not ln.strip().startswith("【")]
                        kps = [f"**要点 {i + 1}**：{ln[:120]}" for i, ln in enumerate(raw_lines[:6])]
                        summary = " ".join(raw_lines[:3])[:260] or f"已从《{filename}》自动解析 {parsed['page_count']} 页讲义与 {len(slide_ids)} 张高清页图。"
                        _, ml_res = db.create_micro_lesson({
                            "course": course,
                            "topic": topic,
                            "plain_summary": summary,
                            "bilingual_key_points": kps,
                            "exam_template": "先给出核心定义 → 列出讲义要点机制 → 结合课件图示或实例作答。",
                            "slide_ids": slide_ids,
                            "source_refs": [f"本地文件解析：{filename}（共 {parsed['page_count']} 页）"],
                        })
                        created_lesson = ml_res["lesson"]
                    return self._send_json(200, {
                        "ok": True,
                        "mode": "lecture",
                        "topic": topic,
                        "format": parsed["format"],
                        "page_count": parsed["page_count"],
                        "slide_ids": slide_ids,
                        "image_count": len(slide_ids),
                        "text": parsed["text"][:24000],
                        "lesson": created_lesson,
                    })
            except RuntimeError as exc:
                return self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                return self._send_json(500, {"error": f"文件解析失败：{exc}"})

        if path == "/api/ai/bootstrap-unit":
            req_provider = str(self.headers.get("X-Ai-Provider") or body.get("provider") or "auto").strip()
            eff_provider = ai_client.resolve_provider(req_provider)
            header_key = self.headers.get("X-Ai-Api-Key") or self.headers.get("X-Gemini-Api-Key")
            api_key, _ = ai_client.resolve_api_key(header_key)
            if eff_provider == "gemini" and not api_key:
                return self._send_json(400, {"error": "请先在右下角助教设置中选择「ChatGPT 订阅额度」或配置 Gemini API Key"})
            course = str(body.get("course") or "").strip()
            topic = str(body.get("topic") or "").strip()
            raw_notes = str(body.get("raw_notes") or "").strip()
            if not course or not topic or not raw_notes:
                return self._send_json(400, {"error": "请填写课程、单元名与讲义/大纲文本"})
            prompt = (
                f"请将以下《{course}》「{topic}」讲义提炼为结构化考试速通包，**仅返回一个合法 JSON 对象**：\n"
                f"讲义材料：\n{raw_notes[:5000]}\n\n"
                f"返回格式：\n"
                f'{{"plain_summary": "3句大白话讲透核心机制", '
                f'"bilingual_key_points": ["**核心词 (English)**：得分解释1", "..."], '
                f'"exam_template": "考场万能答题骨架（核心词用**加粗**）", '
                f'"glossary": [{{"zh": "中文术语", "en": "English Term", "abbr": "", "plain_def": "大白话解释", "exam_trap": "易混坑"}}], '
                f'"questions": [{{"type": "choice", "difficulty": "basic", "prompt": "题干", "options": ["A","B","C","D"], "answer_index": 0, "explanation": "解析"}}]}}'
            )
            res = ai_client.call_ai(
                user_input=prompt,
                provider=eff_provider,
                api_key=header_key if eff_provider == "openai_compat" else api_key,
                model=body.get("model"),
                base_url=self.headers.get("X-Ai-Base-Url") or self.headers.get("X-Gemini-Base-Url") or None,
                allow_resume=False,
            )
            if not res.get("ok"):
                return self._send_json(int(res.get("status", 502)), {"error": res.get("error", "AI 建课失败")})
            parsed = ai_client.parse_json_block(res["text"])
            if not parsed:
                return self._send_json(502, {"error": "AI 返回的结构无法解析为 JSON，请重试"})
            # Save micro-lesson, glossary terms, and questions into SQLite
            _, ml_res = db.create_micro_lesson({
                "course": course,
                "topic": topic,
                "plain_summary": parsed.get("plain_summary", ""),
                "bilingual_key_points": parsed.get("bilingual_key_points") or [],
                "exam_template": parsed.get("exam_template", ""),
                "slide_ids": body.get("slide_ids") or [],
                "source_refs": ["AI 讲义一键建课"],
            })
            gl_added = 0
            q_added = 0
            now = now_iso()
            with db.conn() as c:
                for g in (parsed.get("glossary") or [])[:8]:
                    if g.get("zh"):
                        gid = f"gl-ai-{secrets.token_hex(4)}"
                        gobj = {
                            "id": gid, "course": course, "topic": topic,
                            "zh": g["zh"], "en": g.get("en", ""), "abbr": g.get("abbr", ""),
                            "plain_def": g.get("plain_def", ""), "exam_trap": g.get("exam_trap", ""), "example": "",
                        }
                        c.execute(
                            "INSERT OR IGNORE INTO glossary (id, course, topic, zh, en, abbr, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (gid, course, topic, gobj["zh"], gobj["en"], gobj["abbr"], json.dumps(gobj, ensure_ascii=False)),
                        )
                        gl_added += 1
                for q in (parsed.get("questions") or [])[:5]:
                    qid = f"q-ai-{secrets.token_hex(4)}"
                    qobj = {
                        "id": qid, "course": course, "topic": topic,
                        "type": q.get("type", "choice"), "difficulty": q.get("difficulty", "basic"),
                        "blind_test": False, "prompt": q.get("prompt", ""),
                        "options": q.get("options") or ["A", "B", "C", "D"],
                        "answer_index": int(q.get("answer_index", 0)),
                        "explanation": q.get("explanation", "见微课解析"),
                        "source": {"kind": "依据教材或课件自编", "reference": "AI 讲义一键建课"},
                    }
                    if validate_question_dict(qobj) is None:
                        c.execute(
                            """INSERT OR IGNORE INTO questions (id, course, topic, type, difficulty, blind_test, payload_json, content_hash, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (qid, course, topic, qobj["type"], qobj["difficulty"], 0, json.dumps(qobj, ensure_ascii=False), canonical_hash(qobj), now),
                        )
                        q_added += 1
            return self._send_json(200, {"ok": True, "lesson": ml_res["lesson"], "glossary_added": gl_added, "questions_added": q_added})

        if path == "/api/transcripts/create":
            course = str(body.get("course") or "").strip()
            title = str(body.get("title") or "").strip()
            content_md = str(body.get("content_md") or "").replace("\r\n", "\n").strip()
            if not course or not title or not content_md:
                return self._send_json(400, {"error": "请填写所属课程、讲义标题与讲义原文内容"})
            topic = str(body.get("topic") or "").strip()
            teacher = str(body.get("teacher") or "").strip()
            date_label = str(body.get("date_label") or "").strip()
            kind = str(body.get("kind") or "理论课").strip()
            source_file = str(body.get("source_file") or f"{title}.md").strip()
            headings = []
            h_idx = 0
            for ln in content_md.splitlines():
                hm = re.match(r"^(#{2,3})\s+(.+)$", ln.strip())
                if hm:
                    headings.append({"id": f"sec-{h_idx}", "level": len(hm.group(1)), "text": hm.group(2).strip()})
                    h_idx += 1
            summary = str(body.get("summary") or "").strip()
            if not summary:
                plain_head = re.sub(r"[#>*`\[\]]+", "", content_md[:400]).replace("\n", " ").strip()
                summary = plain_head[:160]
            with db.conn() as c:
                max_no = c.execute("SELECT COALESCE(MAX(lecture_no), 0) FROM lecture_transcripts WHERE course=?", (course,)).fetchone()[0]
                lec_no = int(body.get("lecture_no") or (max_no + 1))
                tid = f"tr-custom-{secrets.token_hex(4)}"
                now = now_iso()
                topics_list = [topic] if topic else []
                c.execute(
                    """INSERT INTO lecture_transcripts
                       (id, course, lecture_no, date_label, period_label, teacher, kind, title, topic, topics_json,
                        summary, headings_json, char_count, read_minutes, source_file, content_md, is_custom, created_at)
                       VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                    (
                        tid, course, lec_no, date_label, teacher, kind, title, topic,
                        json.dumps(topics_list, ensure_ascii=False),
                        summary, json.dumps(headings, ensure_ascii=False),
                        len(content_md), max(3, round(len(content_md) / 750)),
                        source_file, content_md, now,
                    ),
                )
            return self._send_json(200, {"ok": True, "id": tid, "lecture_no": lec_no, "headings_count": len(headings)})

        if path == "/api/transcripts/delete":
            tid = str(body.get("id") or "").strip()
            if not tid:
                return self._send_json(400, {"error": "缺少讲义 ID"})
            with db.conn() as c:
                c.execute("DELETE FROM lecture_transcripts WHERE id=? AND is_custom=1", (tid,))
            return self._send_json(200, {"ok": True})

        if path == "/api/notes/create":
            course = str(body.get("course") or "").strip()
            tid = str(body.get("transcript_id") or "").strip()
            quote_text = str(body.get("quote_text") or "").strip()
            if not course or not tid or not quote_text:
                return self._send_json(400, {"error": "缺少课程、讲义 ID 或摘录原文"})
            client_req_id = str(body.get("client_req_id") or "").strip() or None
            now = now_iso()
            with db.conn() as c:
                if client_req_id:
                    dup = c.execute("SELECT * FROM transcript_notes WHERE client_req_id=?", (client_req_id,)).fetchone()
                    if dup:
                        return self._send_json(200, {"ok": True, "note": dict(dup), "deduped": True})
                nid = f"note-{secrets.token_hex(4)}"
                row_vals = (
                    nid, client_req_id, course, tid,
                    str(body.get("block_id") or "").strip(),
                    str(body.get("section_heading") or "").strip(),
                    str(body.get("timestamp") or "").strip(),
                    quote_text[:1200],
                    str(body.get("note_text") or "").strip()[:1200],
                    str(body.get("color") or "amber").strip(),
                    "",
                    now,
                )
                c.execute(
                    """INSERT INTO transcript_notes
                       (id, client_req_id, course, transcript_id, block_id, section_heading, timestamp, quote_text, note_text, color, card_id, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    row_vals,
                )
                created = dict(c.execute("SELECT * FROM transcript_notes WHERE id=?", (nid,)).fetchone())
            return self._send_json(200, {"ok": True, "note": created})

        if path == "/api/notes/delete":
            nid = str(body.get("id") or "").strip()
            if not nid:
                return self._send_json(400, {"error": "缺少笔记 ID"})
            with db.conn() as c:
                c.execute("DELETE FROM transcript_notes WHERE id=?", (nid,))
            return self._send_json(200, {"ok": True})

        if path == "/api/notes/to-card":
            course = str(body.get("course") or "").strip()
            topic = str(body.get("topic") or "课堂摘录").strip()
            front = str(body.get("front") or "").strip()
            back = str(body.get("back") or "").strip()
            en_term = str(body.get("en") or "").strip()
            trap = str(body.get("exam_trap") or "").strip()
            source_ref = str(body.get("source_ref") or "课堂精校讲义摘录").strip()
            note_id = str(body.get("note_id") or "").strip()
            if not course or not front or not back:
                return self._send_json(400, {"error": "请填写卡片正面问题/概念与背面解答"})
            gid = f"gl-note-{secrets.token_hex(4)}"
            gobj = {
                "id": gid,
                "course": course,
                "topic": topic,
                "zh": front[:120],
                "en": en_term or source_ref,
                "abbr": "",
                "plain_def": back[:800],
                "exam_trap": trap,
                "example": f"出处：{source_ref}",
            }
            now = now_iso()
            with db.conn() as c:
                c.execute(
                    "INSERT INTO glossary (id, course, topic, zh, en, abbr, payload_json, mastery_state) VALUES (?, ?, ?, ?, ?, ?, ?, 'learning')",
                    (gid, course, topic, gobj["zh"], gobj["en"], "", json.dumps(gobj, ensure_ascii=False)),
                )
                c.execute(
                    """INSERT OR REPLACE INTO srs_cards
                       (item_type, item_id, ease, interval_days, reps, due_at, last_rating, updated_at)
                       VALUES ('glossary', ?, 2.5, 0, 0, ?, 2, ?)""",
                    (gid, today_iso(), now),
                )
                if note_id:
                    c.execute("UPDATE transcript_notes SET card_id=? WHERE id=?", (gid, note_id))
            return self._send_json(200, {"ok": True, "card_id": gid, "term": gobj})

        if path == "/api/transcript/deck/upload":
            tid = str(body.get("transcript_id") or "").strip()
            filename = str(body.get("filename") or "lecture_slides.pdf").strip()
            b64 = str(body.get("content_b64") or "").strip()
            if not tid or not b64:
                return self._send_json(400, {"error": "缺少讲义 ID 或 PDF 内容"})
            with db.conn() as c:
                tr_row = c.execute("SELECT course FROM lecture_transcripts WHERE id=?", (tid,)).fetchone()
            course = str(body.get("course") or (tr_row["course"] if tr_row else "")).strip()
            if not course:
                return self._send_json(404, {"error": "未找到目标讲义记录"})
            try:
                raw_bytes = base64.b64decode(b64)
            except Exception:
                return self._send_json(400, {"error": "PDF 内容解码失败"})
            try:
                res = deck_engine.save_uploaded_deck(
                    tid=tid,
                    course=course,
                    filename=filename,
                    raw_bytes=raw_bytes,
                    db=db,
                    user_data_dir=USER_DATA_DIR,
                    now_iso_str=now_iso(),
                )
            except RuntimeError as exc:
                return self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                return self._send_json(500, {"error": f"绑定课件 PDF 失败：{exc}"})
            return self._send_json(200, res)

        return self._send_json(404, {"error": "Unknown API endpoint"})

    def _serve_file(self, target: Path) -> None:
        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "video/mp4" if target.suffix.lower() == ".mp4" else "application/octet-stream"
        total_size = target.stat().st_size
        range_hdr = self.headers.get("Range")
        if range_hdr and range_hdr.startswith("bytes="):
            try:
                spec = range_hdr[len("bytes="):].split(",")[0].strip()
                s_str, e_str = spec.split("-", 1)
                start = int(s_str) if s_str else 0
                end = int(e_str) if e_str else total_size - 1
                start = max(0, min(start, total_size - 1))
                end = max(start, min(end, total_size - 1))
                chunk_len = end - start + 1
                with target.open("rb") as fh:
                    fh.seek(start)
                    data = fh.read(chunk_len)
                self.send_response(206)
                self.send_header("Content-Type", ctype)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Range", f"bytes {start}-{end}/{total_size}")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            except Exception:
                pass
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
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
