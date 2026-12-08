"""Compile the 7 verbatim past exam archives from sources/handoff into data/past_exams_archive.json."""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

PROJ = Path(__file__).resolve().parent.parent
HANDOFF_TEXT = PROJ / "sources" / "handoff" / "检索文本"
DATA = PROJ / "data"

ARCHIVE_SPECS = [
    {
        "id": "cog-2025-2026",
        "course": "认知心理学",
        "year_label": "2025–2026 秋冬",
        "title": "2025–2026 学年秋冬学期《认知心理学》期末原卷",
        "structure_summary": "名词解释 6 选 5（25分）· 简答题 4 选 3（30分）· 问答题 4 选 3（45分）",
        "highlights": ["6选5/4选3/4选3 严禁全做", "注意网络/工作记忆/错误记忆", "实验设计结合自上而下加工"],
        "rel_path": "认知心理学/历年卷/1.pdf.txt",
    },
    {
        "id": "cog-2024-2025",
        "course": "认知心理学",
        "year_label": "2024–2025 学年",
        "title": "2024–2025 学年《认知心理学》真题及参考详解",
        "structure_summary": "名词解释（6题）+ 简答与问答真题整理",
        "highlights": ["What 通路（腹侧通路）", "接近性原则 / 功能固化 / 范畴大小效应", "运动理论与掩蔽范式"],
        "rel_path": "认知心理学/历年卷/2.docx.txt",
    },
    {
        "id": "cog-2021-2024",
        "course": "认知心理学",
        "year_label": "2021–2024 重点汇编",
        "title": "《认知心理学》章节重点与 2021–2024 历年回忆卷汇编",
        "structure_summary": "高分学长考情规则拆解 + 2021–2024 章节高频问答",
        "highlights": ["只考 PPT 重合核心概念", "不考细节年份与冷僻人名", "实验范式与结果逻辑必背"],
        "rel_path": "认知心理学/历年卷/3.pdf.txt",
    },
    {
        "id": "dev-2025-2026",
        "course": "发展心理学",
        "year_label": "2025–2026 秋冬/春夏",
        "title": "2025–2026 学年《发展心理学》秋冬 & 春夏回忆卷",
        "structure_summary": "选择×20 + 填空 + 判断 + 名解×5 + 简答/论述",
        "highlights": ["三山实验/白天黑夜抑制控制", "维果茨基低级/高级心理机能内化", "依恋类型与情绪调节"],
        "rel_path": "发展心理学/历年卷/2025-2026学年_发展心理学历年卷.pdf.txt",
    },
    {
        "id": "dev-2024-2025",
        "course": "发展心理学",
        "year_label": "2024–2025 春夏微辅修",
        "title": "2024–2025 学年春夏《发展心理学》微辅修回忆卷",
        "structure_summary": "选择×20（40分）+ 填空 + 判断 + 名解 + 简答",
        "highlights": ["视崖社会参照", "点红实验（客体我）", "普遍语法过度规则化 & 气质测量"],
        "rel_path": "发展心理学/历年卷/2024-2025学年_发展心理学历年卷.pdf.txt",
    },
    {
        "id": "dev-2023-2024",
        "course": "发展心理学",
        "year_label": "2023–2024 秋冬",
        "title": "2023–2024 学年秋冬《发展心理学》专业课回忆卷",
        "structure_summary": "选择×20 + 填空×10 + 判断×5 + 名解×5 + 论述×1",
        "highlights": ["皮亚杰守恒与自我中心化", "生态系统理论", "错误信念（心理理论）与记忆策略"],
        "rel_path": "发展心理学/历年卷/2023-2024学年_发展心理学历年卷.pdf.txt",
    },
    {
        "id": "mea-2021-2025",
        "course": "心理测量",
        "year_label": "2021–2025 七学期汇编",
        "title": "2021–2025 七学期《心理测量》历年真题全集",
        "structure_summary": "7 个学期简答与计算大题原题（每题 8–10 分）",
        "highlights": ["真分数理论 X=T+E 与信效度关系", "Z/T分数换算与正态超越人数", "猜测校正公式与负值原因 / 内容效度"],
        "rel_path": "心理测量/历年卷.docx.txt",
    },
]


def clean_exam_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\u200b", "")
    text = re.sub(r"\n*===\s*Page\s*\d+\s*===\n*", "\n\n---\n\n", text)
    lines = [ln.rstrip() for ln in text.splitlines()]
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def main() -> None:
    archives = []
    for spec in ARCHIVE_SPECS:
        p = HANDOFF_TEXT / spec["rel_path"]
        if not p.exists():
            raise FileNotFoundError(f"Missing handoff archive: {p}")
        raw = p.read_text(encoding="utf-8")
        content = clean_exam_text(raw)
        archives.append({
            "id": spec["id"],
            "course": spec["course"],
            "year_label": spec["year_label"],
            "title": spec["title"],
            "structure_summary": spec["structure_summary"],
            "highlights": spec["highlights"],
            "char_count": len(content),
            "content": content,
        })

    seed = json.loads((DATA / "seed.json").read_text(encoding="utf-8"))
    topic_hits = Counter()
    for q in seed["questions"]:
        kind = (q.get("source") or {}).get("kind", "")
        if kind in ("历史题面", "回忆题整理", "根据旧题改编"):
            topic_hits[f"{q['course']}::{q['topic']}"] += 1

    out = {
        "archives": archives,
        "topic_hits": dict(topic_hits),
    }
    out_path = DATA / "past_exams_archive.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Built {out_path} with {len(archives)} archives and {sum(topic_hits.values())} past-exam topic hits.")


if __name__ == "__main__":
    main()
