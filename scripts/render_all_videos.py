#!/usr/bin/env python3
"""Batch-render studio HD MP4 explainer videos + cover posters for all 34 ZJU micro-lessons."""
from __future__ import annotations

import concurrent.futures
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

ACCENT_BY_COURSE = {
    "认知心理学": "mint",
    "发展心理学": "coral",
    "心理测量": "sky",
}


def _render_one(args: tuple[dict, list[dict], bool]) -> dict:
    ml, ml_slides, force = args
    import video_engine

    out_dir = ROOT / "static" / "videos"
    mp4 = out_dir / f"{ml['id']}.mp4"
    jpg = out_dir / f"{ml['id']}.jpg"
    if not force and mp4.exists() and jpg.exists() and mp4.stat().st_size > 80_000:
        return {
            "id": ml["id"],
            "course": ml["course"],
            "topic": ml["topic"],
            "url": f"/static/videos/{ml['id']}.mp4",
            "poster": f"/static/videos/{ml['id']}.jpg",
            "size_kb": round(mp4.stat().st_size / 1024, 1),
            "skipped": True,
        }
    t0 = time.time()
    res = video_engine.render_lesson_video(
        lesson=ml,
        slides=ml_slides,
        out_mp4=mp4,
        out_poster=jpg,
        accent=ACCENT_BY_COURSE.get(ml["course"], "mint"),
        static_root=ROOT / "static",
    )
    return {
        "id": ml["id"],
        "course": ml["course"],
        "topic": ml["topic"],
        "url": f"/static/videos/{ml['id']}.mp4",
        "poster": f"/static/videos/{ml['id']}.jpg",
        "duration_sec": res["duration_sec"],
        "size_kb": res["size_kb"],
        "elapsed": round(time.time() - t0, 1),
        "skipped": False,
    }


def main() -> None:
    force = "--force" in sys.argv
    lessons = json.loads((ROOT / "data" / "micro_lessons.json").read_text(encoding="utf-8"))
    slides = json.loads((ROOT / "data" / "slides_catalog.json").read_text(encoding="utf-8"))

    tasks = []
    for ml in lessons:
        ml_slides = [
            s for s in slides
            if s["id"] in ml.get("slide_ids", []) or (s["course"] == ml["course"] and s["topic"] == ml["topic"])
        ]
        tasks.append((ml, ml_slides, force))

    t_all = time.time()
    manifest: dict[str, dict] = {}
    with concurrent.futures.ProcessPoolExecutor(max_workers=4) as ex:
        for idx, res in enumerate(ex.map(_render_one, tasks), start=1):
            manifest[res["id"]] = res
            tag = "SKIP" if res.get("skipped") else f"{res.get('duration_sec', '?')}s | {res['size_kb']}KB | {res.get('elapsed')}s"
            print(f"[{idx:02d}/{len(tasks)}] {res['id']} ({res['topic'][:14]}) -> {tag}", flush=True)

    out_manifest = ROOT / "data" / "generated_videos.json"
    out_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    total_mb = sum(v.get("size_kb", 0) for v in manifest.values()) / 1024.0
    print(f"\nALL {len(manifest)} STUDIO VIDEOS READY in {time.time() - t_all:.1f}s | Total={total_mb:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
