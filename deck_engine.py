"""On-demand PDF lecture slide rendering, caching, and text extraction engine."""
from __future__ import annotations

import io
import json
import os
import re
import shutil
import threading
from pathlib import Path
from typing import Any

try:
    import fitz  # PyMuPDF
except Exception:
    fitz = None  # type: ignore

try:
    from PIL import Image, features as pil_features
    _WEBP_OK = bool(pil_features.check("webp"))
except Exception:
    Image = None  # type: ignore
    _WEBP_OK = False

_RENDER_LOCK = threading.Lock()
_JSON_CACHE_LOCK = threading.Lock()
_JSON_CACHE: dict[str, tuple[int, dict[str, Any]]] = {}


def _safe_id(tid: str) -> str:
    return re.sub(r"[^A-Za-z0-9_\-]", "_", tid).strip("_") or "deck"


def _load_cached_json(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    key = str(path.resolve())
    try:
        mtime = path.stat().st_mtime_ns
    except OSError:
        return {}
    with _JSON_CACHE_LOCK:
        cached = _JSON_CACHE.get(key)
        if cached and cached[0] == mtime:
            return cached[1]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    with _JSON_CACHE_LOCK:
        _JSON_CACHE[key] = (mtime, data)
    return data


def _deck_search_dirs(user_data_dir: Path, data_dir: Path) -> list[Path]:
    dirs = [user_data_dir / "lecture_decks"]
    alt = data_dir / "lecture_decks"
    if alt.resolve() != dirs[0].resolve():
        dirs.append(alt)
    return dirs


def _extract_pages_from_pdf(pdf_path: Path) -> tuple[int, list[dict[str, Any]]]:
    if fitz is None:
        return 0, []
    doc = fitz.open(pdf_path)
    try:
        n = len(doc)
        pages: list[dict[str, Any]] = []
        for idx in range(n):
            txt = (doc[idx].get_text("text") or "").strip()
            title = ""
            for ln in txt.splitlines():
                clean = re.sub(r"\s+", " ", ln).strip()
                if len(clean) >= 2:
                    title = clean[:60]
                    break
            pages.append({"page": idx + 1, "title": title or f"第 {idx + 1:02d} 页"})
        return n, pages
    finally:
        doc.close()


def resolve_deck(tid: str, db: Any, user_data_dir: Path, data_dir: Path) -> dict[str, Any] | None:
    """Resolve bound PDF deck metadata + absolute pdf_path for a lecture transcript."""
    if not tid or fitz is None:
        return None
    # 1. Check SQLite lecture_decks (user-uploaded or explicitly bound decks win)
    try:
        with db.conn() as c:
            row = c.execute(
                "SELECT transcript_id, course, filename, file_path, page_count, page_titles_json, source_kind FROM lecture_decks WHERE transcript_id=?",
                (tid,),
            ).fetchone()
    except Exception:
        row = None

    if row:
        rel = Path(row["file_path"])
        cand = rel if rel.is_absolute() else (user_data_dir / rel)
        if cand.is_file():
            pages = json.loads(row["page_titles_json"] or "[]")
            pc = int(row["page_count"] or len(pages))
            if pc > 0 and not pages:
                pages = [{"page": i + 1, "title": f"第 {i + 1:02d} 页"} for i in range(pc)]
            return {
                "available": True,
                "transcript_id": tid,
                "filename": row["filename"],
                "pdf_path": cand,
                "page_count": pc,
                "pages": pages,
                "source_kind": row["source_kind"],
            }

    # 2. Check manifest.json in UserData/lecture_decks or data/lecture_decks
    safe = _safe_id(tid)
    for ddir in _deck_search_dirs(user_data_dir, data_dir):
        manifest = _load_cached_json(ddir / "manifest.json")
        entry = manifest.get(tid)
        if entry:
            pdf_cand = ddir / f"{safe}.pdf"
            if not pdf_cand.is_file():
                pdf_cand = ddir / f"{tid}.pdf"
            if pdf_cand.is_file():
                return {
                    "available": True,
                    "transcript_id": tid,
                    "filename": entry.get("filename") or pdf_cand.name,
                    "pdf_path": pdf_cand,
                    "page_count": int(entry.get("page_count") or len(entry.get("pages") or [])),
                    "pages": entry.get("pages") or [],
                    "source_kind": "builtin",
                }
        # 3. Direct <tid>.pdf fallback without manifest
        raw_pdf = ddir / f"{safe}.pdf"
        if raw_pdf.is_file():
            n, pages = _extract_pages_from_pdf(raw_pdf)
            return {
                "available": True,
                "transcript_id": tid,
                "filename": raw_pdf.name,
                "pdf_path": raw_pdf,
                "page_count": n,
                "pages": pages,
                "source_kind": "local",
            }
    return None


def render_slide_image(
    tid: str,
    pdf_path: Path,
    page_no: int,
    quality: str,
    user_data_dir: Path,
) -> tuple[bytes, str]:
    """Render a single 1-based PDF page to WebP (or JPEG) with atomic disk caching."""
    if fitz is None:
        raise RuntimeError("当前环境未安装 PyMuPDF，无法按需渲染 PDF 课件页")
    q_mode = "hd" if quality == "hd" else "thumb"
    target_w = 1560.0 if q_mode == "hd" else 680.0
    ext = "webp" if (_WEBP_OK and Image is not None) else "jpg"
    mime = "image/webp" if ext == "webp" else "image/jpeg"

    safe = _safe_id(tid)
    cache_dir = user_data_dir / "slide_cache" / safe
    cache_file = cache_dir / f"p{page_no:04d}_{q_mode}.{ext}"

    try:
        pdf_mtime = pdf_path.stat().st_mtime_ns
    except OSError as exc:
        raise FileNotFoundError(f"课件 PDF 不存在：{exc}") from exc

    if cache_file.is_file():
        try:
            if cache_file.stat().st_mtime_ns >= pdf_mtime:
                return cache_file.read_bytes(), mime
        except OSError:
            pass

    with _RENDER_LOCK:
        # Re-check cache inside lock
        if cache_file.is_file():
            try:
                if cache_file.stat().st_mtime_ns >= pdf_mtime:
                    return cache_file.read_bytes(), mime
            except OSError:
                pass
        doc = fitz.open(pdf_path)
        try:
            if page_no < 1 or page_no > len(doc):
                raise ValueError(f"页码超出范围：1..{len(doc)}")
            page = doc[page_no - 1]
            rect_w = max(float(page.rect.width), 1.0)
            zoom = max(0.35, min(3.2, target_w / rect_w))
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            if ext == "webp" and Image is not None:
                img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                buf = io.BytesIO()
                img.save(buf, format="WEBP", quality=86 if q_mode == "hd" else 80, method=4)
                out_bytes = buf.getvalue()
            else:
                out_bytes = pix.tobytes("jpeg", jpg_quality=88 if q_mode == "hd" else 82)
        finally:
            doc.close()

        cache_dir.mkdir(parents=True, exist_ok=True)
        tmp = cache_dir / f".tmp_{os.getpid()}_{threading.get_ident()}_{page_no}_{q_mode}.{ext}"
        tmp.write_bytes(out_bytes)
        os.replace(tmp, cache_file)
        return out_bytes, mime


def get_slide_text(
    tid: str,
    pdf_path: Path,
    page_no: int,
    user_data_dir: Path,
    data_dir: Path,
) -> str:
    """Return OCR index text if available, else extract live text from PDF page."""
    # Prefer curated OCR index (crucial for scanned image PPTs)
    for ddir in _deck_search_dirs(user_data_dir, data_dir):
        texts = _load_cached_json(ddir / "page_texts.json")
        lec_map = texts.get(tid)
        if isinstance(lec_map, dict):
            hit = lec_map.get(str(page_no))
            if hit:
                return str(hit).strip()
    # Fallback to direct PDF text extraction (for native/user-uploaded PDFs)
    if fitz is not None and pdf_path.is_file():
        doc = fitz.open(pdf_path)
        try:
            if 1 <= page_no <= len(doc):
                return (doc[page_no - 1].get_text("text") or "").strip()[:2000]
        finally:
            doc.close()
    return ""


def save_uploaded_deck(
    tid: str,
    course: str,
    filename: str,
    raw_bytes: bytes,
    db: Any,
    user_data_dir: Path,
    now_iso_str: str,
) -> dict[str, Any]:
    """Validate and bind a user-uploaded PDF slide deck to a transcript (supports next-semester courses)."""
    if fitz is None:
        raise RuntimeError("当前环境缺少 PyMuPDF，无法绑定 PDF 课件")
    if not raw_bytes or len(raw_bytes) < 64:
        raise RuntimeError("PDF 文件为空或损坏")
    try:
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
    except Exception as exc:
        raise RuntimeError(f"无法解析 PDF 文件：{exc}") from exc
    try:
        n = len(doc)
        if n <= 0:
            raise RuntimeError("该 PDF 没有有效页面")
        pages: list[dict[str, Any]] = []
        for idx in range(n):
            txt = (doc[idx].get_text("text") or "").strip()
            title = ""
            for ln in txt.splitlines():
                clean = re.sub(r"\s+", " ", ln).strip()
                if len(clean) >= 2:
                    title = clean[:60]
                    break
            pages.append({"page": idx + 1, "title": title or f"第 {idx + 1:02d} 页"})
    finally:
        doc.close()

    safe = _safe_id(tid)
    decks_dir = user_data_dir / "lecture_decks"
    decks_dir.mkdir(parents=True, exist_ok=True)
    target_pdf = decks_dir / f"{safe}.pdf"
    target_pdf.write_bytes(raw_bytes)

    # Clear stale rendered cache for this transcript
    cache_dir = user_data_dir / "slide_cache" / safe
    if cache_dir.is_dir():
        shutil.rmtree(cache_dir, ignore_errors=True)

    rel_path = f"lecture_decks/{safe}.pdf"
    with db.conn() as c:
        c.execute(
            """INSERT OR REPLACE INTO lecture_decks
               (transcript_id, course, filename, file_path, page_count, page_titles_json, source_kind, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'custom', ?)""",
            (tid, course, filename, rel_path, n, json.dumps(pages, ensure_ascii=False), now_iso_str),
        )
    return {
        "ok": True,
        "available": True,
        "transcript_id": tid,
        "filename": filename,
        "page_count": n,
        "pages": pages,
        "source_kind": "custom",
    }


_SENIOR_DOC_LABELS: dict[str, str] = {
    "guide-psy-note13": "《心理测量》13 页考前速通核心笔记（原版含 37 图）.pdf",
    "guide-psy-rv": "猹猹《心理测量-2022-RV》（47 页原版）.pdf",
    "guide-dev-outline": "金楠、周边《发展心理学课程提纲》（73 页原版）.pdf",
    "guide-cog-rv": "猹猹《认知心理学-2022-RV》（82 页原版）.pdf",
    "dev-defs-cha": "2022 查一畅《发展心理学名词解释》（13 页原版）.pdf",
}

_SENIOR_PAGECOUNT_CACHE: dict[str, tuple[int, int]] = {}


def resolve_senior_doc(doc_id: str, user_data_dir: Path, data_dir: Path) -> dict[str, Any] | None:
    """Resolve an original senior study PDF for on-demand HD WebP page rendering."""
    safe = _safe_id(doc_id)
    if safe not in _SENIOR_DOC_LABELS or fitz is None:
        return None
    candidates = [
        user_data_dir / "senior_docs" / f"{safe}.pdf",
        data_dir / "senior_docs" / f"{safe}.pdf",
    ]
    pdf_path = next((p for p in candidates if p.is_file()), None)
    if pdf_path is None:
        return None
    try:
        mtime = pdf_path.stat().st_mtime_ns
    except OSError:
        return None
    key = str(pdf_path.resolve())
    cached = _SENIOR_PAGECOUNT_CACHE.get(key)
    if cached and cached[0] == mtime:
        page_count = cached[1]
    else:
        doc = fitz.open(pdf_path)
        try:
            page_count = len(doc)
        finally:
            doc.close()
        _SENIOR_PAGECOUNT_CACHE[key] = (mtime, page_count)
    return {
        "available": True,
        "doc_id": safe,
        "filename": _SENIOR_DOC_LABELS[safe],
        "pdf_path": pdf_path,
        "page_count": page_count,
    }
