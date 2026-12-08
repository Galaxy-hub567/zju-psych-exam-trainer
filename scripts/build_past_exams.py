"""Compile the 7 verbatim past exam archives (including all embedded original figures) into data/past_exams_archive.json and static/past_exams/."""
from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path

import fitz  # PyMuPDF

PROJ = Path(__file__).resolve().parent.parent
HANDOFF_ORIG = PROJ / "sources" / "handoff" / "核心原件"
HANDOFF_TEXT = PROJ / "sources" / "handoff" / "检索文本"
STATIC_PAST = PROJ / "static" / "past_exams"
DATA = PROJ / "data"

ARCHIVE_SPECS = [
    {
        "id": "cog-2025-2026",
        "course": "认知心理学",
        "year_label": "2025–2026 秋冬",
        "title": "2025–2026 学年秋冬学期《认知心理学》期末原卷",
        "structure_summary": "名词解释 6 选 5（25分）· 简答题 4 选 3（30分）· 问答题 4 选 3（45分）",
        "highlights": ["6选5/4选3/4选3 严禁全做", "含 14 张原卷题图与答案图解", "注意网络 / 工作记忆 / 语义网络"],
        "orig_rel": "认知心理学/历年卷/1.pdf",
        "text_rel": "认知心理学/历年卷/1.pdf.txt",
        "mode": "pdf_rich",
    },
    {
        "id": "cog-2024-2025",
        "course": "认知心理学",
        "year_label": "2024–2025 学年",
        "title": "2024–2025 学年《认知心理学》真题及参考详解",
        "structure_summary": "名词解释（6题）+ 简答与问答真题整理",
        "highlights": ["What 通路（腹侧通路）", "接近性原则 / 功能固化 / 范畴大小效应", "运动理论与掩蔽范式"],
        "orig_rel": "认知心理学/历年卷/2.docx",
        "text_rel": "认知心理学/历年卷/2.docx.txt",
        "mode": "text",
    },
    {
        "id": "cog-2021-2024",
        "course": "认知心理学",
        "year_label": "2021–2024 重点汇编",
        "title": "《认知心理学》章节重点与 2021–2024 历年回忆卷汇编",
        "structure_summary": "高分学长考情规则拆解 + 2021–2024 章节高频问答与配图",
        "highlights": ["含 12 张核心神经/视觉/意识原图", "只考 PPT 重合核心概念", "实验范式与结果逻辑必背"],
        "orig_rel": "认知心理学/历年卷/3.pdf",
        "text_rel": "认知心理学/历年卷/3.pdf.txt",
        "mode": "pdf_rich",
    },
    {
        "id": "dev-2025-2026",
        "course": "发展心理学",
        "year_label": "2025–2026 秋冬/春夏",
        "title": "2025–2026 学年《发展心理学》秋冬 & 春夏回忆卷",
        "structure_summary": "选择×20 + 填空 + 判断 + 名解×5 + 简答/论述",
        "highlights": ["三山实验/白天黑夜抑制控制", "维果茨基低级/高级心理机能内化", "依恋类型与情绪调节"],
        "orig_rel": "发展心理学/历年卷/2025-2026学年_发展心理学历年卷.pdf",
        "text_rel": "发展心理学/历年卷/2025-2026学年_发展心理学历年卷.pdf.txt",
        "mode": "text",
    },
    {
        "id": "dev-2024-2025",
        "course": "发展心理学",
        "year_label": "2024–2025 春夏微辅修",
        "title": "2024–2025 学年春夏《发展心理学》微辅修回忆卷",
        "structure_summary": "选择×20（40分）+ 填空 + 判断 + 名解 + 简答",
        "highlights": ["视崖社会参照", "点红实验（客体我）", "普遍语法过度规则化 & 气质测量"],
        "orig_rel": "发展心理学/历年卷/2024-2025学年_发展心理学历年卷.pdf",
        "text_rel": "发展心理学/历年卷/2024-2025学年_发展心理学历年卷.pdf.txt",
        "mode": "text",
    },
    {
        "id": "dev-2023-2024",
        "course": "发展心理学",
        "year_label": "2023–2024 秋冬",
        "title": "2023–2024 学年秋冬《发展心理学》专业课回忆卷",
        "structure_summary": "选择×20 + 填空×10 + 判断×5 + 名解×5 + 论述×1",
        "highlights": ["皮亚杰守恒与自我中心化", "生态系统理论", "错误信念（心理理论）与记忆策略"],
        "orig_rel": "发展心理学/历年卷/2023-2024学年_发展心理学历年卷.pdf",
        "text_rel": "发展心理学/历年卷/2023-2024学年_发展心理学历年卷.pdf.txt",
        "mode": "text",
    },
    {
        "id": "mea-2021-2025",
        "course": "心理测量",
        "year_label": "2021–2025 七学期汇编",
        "title": "2021–2025 七学期《心理测量》历年真题全集",
        "structure_summary": "7 个学期简答与计算大题原题（每题 8–10 分）",
        "highlights": ["含 3 张原卷计算表/题图", "真分数理论 X=T+E 与信效度关系", "分半信度、T分数与猜测校正公式"],
        "orig_rel": "心理测量/历年卷.docx",
        "text_rel": "心理测量/历年卷.docx.txt",
        "mode": "docx_rich",
    },
]

HEADING_RE = re.compile(r"^(一|二|三|四|五|六)、|^(第一|第二|第三)|^(20\d{2}[-–]20\d{2}|20\d{2})|^\d+[\.、]")


def is_heading(line: str) -> bool:
    s = line.strip()
    return bool(s) and bool(HEADING_RE.match(s))


def clean_exam_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\u200b", "")
    text = re.sub(r"\n*===\s*Page\s*\d+\s*===\n*", "\n\n---\n\n", text)
    lines = [ln.rstrip() for ln in text.splitlines()]
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


def text_to_blocks(content: str) -> list[dict]:
    blocks: list[dict] = []
    for ln in content.split("\n"):
        s = ln.strip()
        if not s:
            continue
        if s == "---":
            blocks.append({"type": "divider"})
        elif is_heading(s):
            blocks.append({"type": "heading", "text": s})
        else:
            blocks.append({"type": "text", "text": s})
    return blocks


def extract_pdf_rich(spec: dict) -> tuple[list[dict], list[dict], str]:
    pdf_path = HANDOFF_ORIG / spec["orig_rel"]
    doc = fitz.open(pdf_path)
    blocks: list[dict] = []
    images: list[dict] = []
    plain_lines: list[str] = []
    img_seq = 0

    for p_idx, page in enumerate(doc):
        page_num = p_idx + 1
        if p_idx > 0:
            blocks.append({"type": "divider", "text": f"第 {page_num} 页"})
            plain_lines.append("---")

        # Map image bbox -> xref so we extract crisp original pixmaps cleanly
        page_img_infos = page.get_image_info(xrefs=True)
        raw_blocks = sorted(
            page.get_text("dict")["blocks"],
            key=lambda b: (round(b["bbox"][1], 1), round(b["bbox"][0], 1)),
        )
        last_context = ""

        for b in raw_blocks:
            if b["type"] == 0:
                lines_txt = []
                for l in b.get("lines", []):
                    l_str = "".join(s.get("text", "") for s in l.get("spans", "")).replace("\u200b", "").strip()
                    if l_str:
                        lines_txt.append(l_str)
                for l_str in lines_txt:
                    last_context = l_str[:40]
                    plain_lines.append(l_str)
                    blocks.append({"type": "heading" if is_heading(l_str) else "text", "text": l_str})
            elif b["type"] == 1:
                img_seq += 1
                fname = f"{spec['id'].replace('-', '_')}_p{page_num:02d}_i{img_seq:02d}.png"
                out_file = STATIC_PAST / fname

                # Find matching xref by closest bbox, else use raw embedded bytes
                bx0, by0, bx1, by1 = b["bbox"]
                matched_xref = 0
                best_dist = 1e9
                for info in page_img_infos:
                    ix0, iy0, ix1, iy1 = info["bbox"]
                    dist = abs(ix0 - bx0) + abs(iy0 - by0) + abs(ix1 - bx1) + abs(iy1 - by1)
                    if dist < best_dist:
                        best_dist = dist
                        matched_xref = info.get("xref", 0)

                saved = False
                if matched_xref and best_dist < 40:
                    try:
                        pix = fitz.Pixmap(doc, matched_xref)
                        if pix.n - pix.alpha > 3:
                            pix = fitz.Pixmap(fitz.csRGB, pix)
                        pix.save(str(out_file))
                        saved = True
                    except Exception:
                        saved = False
                if not saved and b.get("image"):
                    # Fallback to raw image bytes saved via fitz.Pixmap
                    pix = fitz.Pixmap(b["image"])
                    if pix.n - pix.alpha > 3:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    pix.save(str(out_file))

                url = f"/static/past_exams/{fname}"
                caption = f"原卷第 {page_num} 页插图 #{img_seq}" + (f"（接上文：{last_context}…）" if last_context else "")
                images.append({"url": url, "caption": caption, "page": page_num})
                blocks.append({"type": "image", "url": url, "caption": caption, "page": page_num})

    return blocks, images, "\n".join(plain_lines)


def extract_docx_rich(spec: dict) -> tuple[list[dict], list[dict], str]:
    docx_path = HANDOFF_ORIG / spec["orig_rel"]
    blocks: list[dict] = []
    images: list[dict] = []
    plain_lines: list[str] = []

    ns = {
        "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    }
    embed_attr = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"

    with zipfile.ZipFile(docx_path) as z:
        rels = ET.fromstring(z.read("word/_rels/document.xml.rels"))
        rid_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        doc_xml = ET.fromstring(z.read("word/document.xml"))

        last_context = ""
        img_seq = 0

        for p in doc_xml.findall(".//w:p", ns):
            ptxt = "".join(t.text or "" for t in p.findall(".//w:t", ns)).replace("\u200b", "").strip()
            if ptxt:
                last_context = ptxt[:45]
                plain_lines.append(ptxt)
                blocks.append({"type": "heading" if is_heading(ptxt) else "text", "text": ptxt})

            for blip in p.findall(".//a:blip", ns):
                rid = blip.attrib.get(embed_attr, "")
                target = rid_map.get(rid, "")
                if not target:
                    continue
                zip_member = f"word/{target.lstrip('/')}"
                if zip_member not in z.namelist():
                    continue
                img_seq += 1
                ext = Path(target).suffix.lower() or ".png"
                fname = f"{spec['id'].replace('-', '_')}_img{img_seq:02d}{ext}"
                out_file = STATIC_PAST / fname
                out_file.write_bytes(z.read(zip_member))

                url = f"/static/past_exams/{fname}"
                caption = f"历年卷原题插图 #{img_seq}" + (f"（对应题目：{last_context}…）" if last_context else "")
                images.append({"url": url, "caption": caption, "page": img_seq})
                blocks.append({"type": "image", "url": url, "caption": caption, "page": img_seq})

    return blocks, images, "\n".join(plain_lines)


def main() -> None:
    STATIC_PAST.mkdir(parents=True, exist_ok=True)
    # Clean old extracted images before regenerating
    for old in STATIC_PAST.glob("*"):
        if old.is_file():
            old.unlink()

    archives = []
    total_imgs = 0

    for spec in ARCHIVE_SPECS:
        mode = spec["mode"]
        if mode == "pdf_rich":
            blocks, images, content = extract_pdf_rich(spec)
        elif mode == "docx_rich":
            blocks, images, content = extract_docx_rich(spec)
        else:
            raw = (HANDOFF_TEXT / spec["text_rel"]).read_text(encoding="utf-8")
            content = clean_exam_text(raw)
            blocks = text_to_blocks(content)
            images = []

        total_imgs += len(images)
        archives.append({
            "id": spec["id"],
            "course": spec["course"],
            "year_label": spec["year_label"],
            "title": spec["title"],
            "structure_summary": spec["structure_summary"],
            "highlights": spec["highlights"],
            "char_count": len(content),
            "image_count": len(images),
            "images": images,
            "blocks": blocks,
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
        "total_images": total_imgs,
    }
    out_path = DATA / "past_exams_archive.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Built {out_path}: {len(archives)} archives, {total_imgs} embedded original figures, {sum(topic_hits.values())} past-exam topic hits.")


if __name__ == "__main__":
    main()
