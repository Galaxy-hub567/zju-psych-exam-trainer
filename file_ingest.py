"""Local document ingestion engine for UniSprint Studio (PDF / PPTX / DOCX / TXT / MD).

Gracefully degrades if optional document parsing packages (PyMuPDF, python-docx, python-pptx)
are not installed in a slim cloud environment, while providing full high-DPI slide rendering
and embedded past-exam figure extraction in the Windows Desktop Software.
"""
from __future__ import annotations

import io
import re
import secrets
from pathlib import Path

try:
    import pymupdf as fitz  # PyMuPDF >= 1.24 / 2.x
except Exception:
    try:
        import fitz  # fallback older PyMuPDF
    except Exception:
        fitz = None  # type: ignore

try:
    import docx  # python-docx
except Exception:
    docx = None  # type: ignore

try:
    from pptx import Presentation  # python-pptx
except Exception:
    Presentation = None  # type: ignore


def get_capabilities() -> dict[str, bool]:
    return {
        "pdf": fitz is not None,
        "docx": docx is not None,
        "pptx": Presentation is not None,
        "txt": True,
    }


def _heading_like(text: str) -> bool:
    t = text.strip()
    if not t:
        return False
    return bool(re.match(r"^(第[一二三四五六七八九十\d]+[章讲节题部分]|[一二三四五六七八九十]+、|\d+[\.、]|#+\s)", t))


def ingest_lecture_file(
    filename: str,
    raw_bytes: bytes,
    course: str,
    topic: str,
    upload_dir: Path,
    max_slide_images: int = 20,
) -> dict:
    """Parse a lecture PDF / PPTX / DOCX / TXT into text + local slide image items."""
    ext = Path(filename).suffix.lower()
    batch_id = f"lec_{secrets.token_hex(4)}"
    slides_out_dir = upload_dir / "slides" / batch_id
    slide_items: list[dict] = []
    text_parts: list[str] = []
    page_count = 0

    if ext == ".pdf":
        if fitz is None:
            raise RuntimeError("当前云端精简环境未安装 PDF 解析引擎，请使用 Windows 桌面版 UniSprint Studio 直接拖入 PDF！")
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
        page_count = len(doc)
        slides_out_dir.mkdir(parents=True, exist_ok=True)
        # Render evenly sampled pages if PDF is huge, or every page up to max_slide_images
        if page_count <= max_slide_images:
            render_indices = set(range(page_count))
        else:
            step = page_count / max_slide_images
            render_indices = {int(i * step) for i in range(max_slide_images)}

        for idx in range(page_count):
            page = doc.load_page(idx)
            txt = (page.get_text("text") or "").strip()
            if txt:
                text_parts.append(f"【P{idx + 1}】\n{txt}")
            if idx in render_indices:
                pix = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
                fname = f"p{idx + 1:03d}.png"
                pix.save(str(slides_out_dir / fname))
                first_line = next((ln.strip() for ln in txt.splitlines() if len(ln.strip()) >= 3), f"{Path(filename).stem} 第 {idx + 1} 页")
                slide_items.append({
                    "id": f"usl-{batch_id}-p{idx + 1}",
                    "course": course,
                    "topic": topic,
                    "url": f"/static/user/slides/{batch_id}/{fname}",
                    "caption": first_line[:60],
                    "source_lecture": Path(filename).stem,
                    "source_page": idx + 1,
                    "ocr_snippet": re.sub(r"\s+", " ", txt)[:160],
                })
        doc.close()

    elif ext == ".pptx":
        if Presentation is None:
            raise RuntimeError("当前环境未安装 PPTX 解析引擎，请使用 Windows 桌面版 UniSprint Studio 拖入 PPTX！")
        prs = Presentation(io.BytesIO(raw_bytes))
        page_count = len(prs.slides)
        img_counter = 0
        for idx, slide in enumerate(prs.slides, start=1):
            lines: list[str] = []
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False):
                    t = (shape.text_frame.text or "").strip()
                    if t:
                        lines.append(t)
                if getattr(shape, "shape_type", None) == 13 and img_counter < max_slide_images:  # PICTURE
                    try:
                        img = shape.image
                        ext_img = (img.ext or "png").lower()
                        if ext_img in ("png", "jpg", "jpeg", "webp"):
                            slides_out_dir.mkdir(parents=True, exist_ok=True)
                            img_counter += 1
                            fname = f"s{idx:03d}_img{img_counter}.{ext_img}"
                            (slides_out_dir / fname).write_bytes(img.blob)
                            slide_items.append({
                                "id": f"usl-{batch_id}-s{idx}-{img_counter}",
                                "course": course,
                                "topic": topic,
                                "url": f"/static/user/slides/{batch_id}/{fname}",
                                "caption": (lines[0][:60] if lines else f"{Path(filename).stem} 幻灯片 P{idx}"),
                                "source_lecture": Path(filename).stem,
                                "source_page": idx,
                                "ocr_snippet": " ".join(lines)[:160],
                            })
                    except Exception:
                        pass
            if lines:
                text_parts.append(f"【Slide {idx}】\n" + "\n".join(lines))

    elif ext == ".docx":
        if docx is None:
            raise RuntimeError("当前环境未安装 Word 解析引擎，请使用 Windows 桌面版 UniSprint Studio 拖入 DOCX！")
        d = docx.Document(io.BytesIO(raw_bytes))
        for p in d.paragraphs:
            t = (p.text or "").strip()
            if t:
                text_parts.append(t)
        for tbl in d.tables:
            for row in tbl.rows:
                cells = [c.text.strip().replace("\n", " ") for c in row.cells if c.text.strip()]
                if cells:
                    text_parts.append(" | ".join(cells))
        page_count = max(1, len(text_parts) // 18)

    elif ext in (".txt", ".md", ".csv"):
        try:
            txt = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            txt = raw_bytes.decode("gbk", errors="replace")
        text_parts.append(txt.strip())
        page_count = 1
    else:
        raise RuntimeError(f"暂不支持的文件格式：{ext}（支持 .pdf / .pptx / .docx / .txt / .md）")

    full_text = "\n\n".join(text_parts).strip()
    return {
        "format": ext.lstrip("."),
        "filename": filename,
        "page_count": page_count,
        "text": full_text,
        "slide_items": slide_items,
        "image_count": len(slide_items),
    }


def ingest_past_exam_file(
    filename: str,
    raw_bytes: bytes,
    course: str,
    upload_dir: Path,
    max_images: int = 30,
) -> dict:
    """Parse a past exam DOCX / PDF / TXT into ordered text+image blocks for PastExamsView."""
    ext = Path(filename).suffix.lower()
    batch_id = f"pe_{secrets.token_hex(4)}"
    img_dir = upload_dir / "past_exams" / batch_id
    blocks: list[dict] = []
    images: list[dict] = []
    text_lines: list[str] = []

    if ext == ".docx":
        if docx is None:
            raise RuntimeError("当前环境未安装 Word 解析引擎，请使用 Windows 桌面版 UniSprint Studio 拖入 DOCX 原卷！")
        d = docx.Document(io.BytesIO(raw_bytes))
        rel_map = d.part.rels
        img_idx = 0

        for child in d.element.body.iterchildren():
            tag = child.tag.split("}")[-1]
            if tag == "p":
                p_text = "".join(child.itertext()).strip()
                if p_text:
                    text_lines.append(p_text)
                    blocks.append({
                        "type": "heading" if _heading_like(p_text) else "text",
                        "text": p_text,
                    })
                # Extract embedded drawings / images inside paragraph
                for elem in child.iter():
                    etag = elem.tag.split("}")[-1]
                    rid = None
                    if etag == "blip":
                        for k, v in elem.attrib.items():
                            if k.endswith("embed"):
                                rid = v
                    elif etag == "imagedata":
                        for k, v in elem.attrib.items():
                            if k.endswith("id"):
                                rid = v
                    if rid and rid in rel_map and img_idx < max_images:
                        part = rel_map[rid].target_part
                        blob = getattr(part, "blob", None)
                        if blob:
                            part_ext = Path(str(part.partname)).suffix.lower() or ".png"
                            if part_ext not in (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"):
                                part_ext = ".png"
                            img_dir.mkdir(parents=True, exist_ok=True)
                            img_idx += 1
                            fname = f"fig_{img_idx:02d}{part_ext}"
                            (img_dir / fname).write_bytes(blob)
                            url = f"/static/user/past_exams/{batch_id}/{fname}"
                            cap = f"原卷插图 #{img_idx}（{Path(filename).stem}）"
                            images.append({"url": url, "caption": cap})
                            blocks.append({"type": "image", "url": url, "caption": cap})
            elif tag == "tbl":
                for tr in child.iter():
                    if tr.tag.split("}")[-1] == "tr":
                        row_txt = " | ".join(
                            "".join(tc.itertext()).strip().replace("\n", " ")
                            for tc in tr
                            if tc.tag.split("}")[-1] == "tc" and "".join(tc.itertext()).strip()
                        )
                        if row_txt:
                            text_lines.append(row_txt)
                            blocks.append({"type": "text", "text": row_txt})

    elif ext == ".pdf":
        if fitz is None:
            raise RuntimeError("当前环境未安装 PDF 解析引擎，请使用 Windows 桌面版 UniSprint Studio 拖入 PDF 原卷！")
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
        img_dir.mkdir(parents=True, exist_ok=True)
        for idx in range(len(doc)):
            page = doc.load_page(idx)
            txt = (page.get_text("text") or "").strip()
            blocks.append({"type": "divider", "text": f"第 {idx + 1} 页"})
            if txt:
                for ln in txt.splitlines():
                    ln_s = ln.strip()
                    if ln_s:
                        text_lines.append(ln_s)
                        blocks.append({
                            "type": "heading" if _heading_like(ln_s) else "text",
                            "text": ln_s,
                        })
            # Render page image if it contains figures/scanned content (up to max_images)
            has_imgs = len(page.get_images(full=True)) > 0 or len(txt) < 60
            if has_imgs and len(images) < max_images:
                pix = page.get_pixmap(matrix=fitz.Matrix(1.6, 1.6), alpha=False)
                fname = f"page_{idx + 1:02d}.png"
                pix.save(str(img_dir / fname))
                url = f"/static/user/past_exams/{batch_id}/{fname}"
                cap = f"{Path(filename).stem} · 第 {idx + 1} 页原卷扫描/插图"
                images.append({"url": url, "caption": cap})
                blocks.append({"type": "image", "url": url, "caption": cap})
        doc.close()

    elif ext in (".txt", ".md"):
        try:
            txt = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            txt = raw_bytes.decode("gbk", errors="replace")
        for ln in txt.splitlines():
            ln_s = ln.strip()
            if ln_s:
                text_lines.append(ln_s)
                blocks.append({"type": "heading" if _heading_like(ln_s) else "text", "text": ln_s})
    else:
        raise RuntimeError(f"暂不支持的原卷格式：{ext}（支持 .docx / .pdf / .txt / .md）")

    return {
        "format": ext.lstrip("."),
        "content": "\n".join(text_lines),
        "blocks": blocks,
        "images": images,
        "image_count": len(images),
    }
