#!/usr/bin/env python3
"""Import all 54 deduplicated per-lecture PDF decks & OCR page indices to D: drive UserData."""
from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

import fitz  # PyMuPDF

ROOT = Path(__file__).resolve().parent.parent
SRC_ROOT = Path(r"C:\Users\hp\Desktop\心理学三门核心课_完善资料库")
TRANSCRIPTS_JSON = ROOT / "data" / "lecture_transcripts.json"

TARGET_DIRS = [
    ROOT / "release" / "UniSprintStudio" / "UserData" / "lecture_decks",
    ROOT / "data" / "lecture_decks",
]

COURSE_MAP = {
    "认知心理学": SRC_ROOT / "认知心理学_完善资料库",
    "发展心理学": SRC_ROOT / "发展心理学_完善资料库",
    "心理测量": SRC_ROOT / "心理测量_完善资料库",
}


def parse_ocr_index(md_path: Path) -> dict[int, dict[str, str]]:
    """Parse `## 第 XX 页...` sections from 02_PPT文字索引 markdown."""
    if not md_path or not md_path.is_file():
        return {}
    text = md_path.read_text(encoding="utf-8", errors="ignore")
    pages: dict[int, dict[str, str]] = {}
    matches = list(re.finditer(r"^##\s*第\s*0*(\d+)\s*页.*$", text, flags=re.M))
    for i, m in enumerate(matches):
        pno = int(m.group(1))
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        body = text[start:end].strip()
        lines = [ln.strip() for ln in body.splitlines() if ln.strip() and not ln.strip().startswith("#")]
        title = ""
        for ln in lines:
            clean = re.sub(r"^[·•\-\*\d\.\s]+", "", ln).strip()
            if len(clean) >= 2:
                title = clean[:60]
                break
        pages[pno] = {"title": title, "text": body[:1600]}
    return pages


def extract_pdf_page_title(doc: fitz.Document, idx: int) -> tuple[str, str]:
    txt = (doc[idx].get_text("text") or "").strip()
    if not txt:
        return "", ""
    for ln in txt.splitlines():
        clean = re.sub(r"\s+", " ", ln).strip()
        if len(clean) >= 2:
            return clean[:60], txt[:1600]
    return "", txt[:1600]


def find_numbered_file(folder: Path, lecture_no: int, ext: str) -> Path | None:
    if not folder.is_dir():
        return None
    for f in sorted(folder.glob(f"*{ext}")):
        m = re.match(r"^0*(\d+)_", f.name)
        if m and int(m.group(1)) == lecture_no:
            return f
    return None


def main() -> None:
    if not SRC_ROOT.is_dir():
        raise SystemExit(f"Source library not found: {SRC_ROOT}")
    transcripts = json.loads(TRANSCRIPTS_JSON.read_text(encoding="utf-8"))
    primary_dir = TARGET_DIRS[0]
    mirror_dir = TARGET_DIRS[1]
    primary_dir.mkdir(parents=True, exist_ok=True)
    mirror_dir.mkdir(parents=True, exist_ok=True)

    manifest: dict[str, dict] = {}
    page_texts: dict[str, dict[str, str]] = {}
    total_pages = 0
    copied = 0

    for tr in transcripts:
        tid = tr["id"]
        course = tr["course"]
        lno = int(tr["lecture_no"])
        cdir = COURSE_MAP.get(course)
        if not cdir:
            continue
        pdf_src = find_numbered_file(cdir / "01_PPT精简去重版_分讲", lno, ".pdf")
        ocr_src = find_numbered_file(cdir / "02_PPT文字索引", lno, ".md")
        if not pdf_src:
            print(f"[WARN] Missing PDF for {tid} ({course} #{lno})")
            continue

        dst_primary = primary_dir / f"{tid}.pdf"
        dst_mirror = mirror_dir / f"{tid}.pdf"

        if not dst_primary.exists() or dst_primary.stat().st_size != pdf_src.stat().st_size:
            shutil.copy2(pdf_src, dst_primary)
            copied += 1

        # Hardlink mirror on same D: NTFS volume (0 extra disk space!)
        if dst_mirror.exists():
            try:
                if dst_mirror.stat().st_ino != dst_primary.stat().st_ino:
                    dst_mirror.unlink()
                    os.link(dst_primary, dst_mirror)
            except Exception:
                shutil.copy2(dst_primary, dst_mirror)
        else:
            try:
                os.link(dst_primary, dst_mirror)
            except Exception:
                shutil.copy2(dst_primary, dst_mirror)

        ocr_map = parse_ocr_index(ocr_src) if ocr_src else {}
        doc = fitz.open(dst_primary)
        n_pages = len(doc)
        pages_meta: list[dict] = []
        texts_for_tid: dict[str, str] = {}
        for p_idx in range(n_pages):
            pno = p_idx + 1
            ocr_entry = ocr_map.get(pno)
            title = (ocr_entry or {}).get("title") or ""
            txt = (ocr_entry or {}).get("text") or ""
            if not title or not txt:
                pdf_title, pdf_txt = extract_pdf_page_title(doc, p_idx)
                title = title or pdf_title
                txt = txt or pdf_txt
            pages_meta.append({"page": pno, "title": title or f"第 {pno:02d} 页"})
            if txt:
                texts_for_tid[str(pno)] = txt
        doc.close()

        manifest[tid] = {
            "transcript_id": tid,
            "course": course,
            "lecture_no": lno,
            "filename": pdf_src.name,
            "rel_path": f"lecture_decks/{tid}.pdf",
            "page_count": n_pages,
            "pages": pages_meta,
        }
        page_texts[tid] = texts_for_tid
        total_pages += n_pages

    manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2)
    texts_json = json.dumps(page_texts, ensure_ascii=False)
    for d in TARGET_DIRS:
        (d / "manifest.json").write_text(manifest_json, encoding="utf-8")
        (d / "page_texts.json").write_text(texts_json, encoding="utf-8")

    print(f"DONE: {len(manifest)}/54 lecture decks linked ({copied} copied, {total_pages} total pages)")
    print(f"  manifest.json:   {len(manifest_json)/1024:.1f} KB")
    print(f"  page_texts.json: {len(texts_json)/1024:.1f} KB")


if __name__ == "__main__":
    main()
