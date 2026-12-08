"""UniSprint Studio — Neural-Voiced HD Motion-Graphics MP4 Video Engine.

Generates crisp 1280x720 24fps H.264 MP4 explainer videos with:
- Offline 22.05kHz broadcast Mandarin neural narration (Matcha-Icefall-ZH-Baker + Vocos via sherpa-onnx)
- Warm synthesized ambient acoustic lo-fi pad + subtle scene-transition chimes
- Choreographed 5-Act motion graphics (Title Hook, Staggered Core Mechanism Cards,
  HD Slide Ken-Burns Spotlight, Split-Screen VS Clash Card, Step-by-Step Exam Blueprint)
- Real-time voice-reactive 7-bar audio equalizer + frame-accurate synced broadcast subtitles
"""
from __future__ import annotations

import math
import os
import re
import subprocess
import sys
import tempfile
import threading
import wave
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Paths & Lazy Model Singletons
# ---------------------------------------------------------------------------
_TTS_LOCK = threading.Lock()
_TTS_INSTANCE: Any = None
_TTS_SR = 22050

DEFAULT_TTS_MODEL_DIRS = [
    Path(os.environ.get("UNISPRINT_TTS_DIR", "")) if os.environ.get("UNISPRINT_TTS_DIR") else None,
    (Path(sys._MEIPASS) / "tts_models") if (getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS")) else None,  # type: ignore[attr-defined]
    Path(r"D:\AntigravityProjects\.tts-models"),
    Path(__file__).resolve().parent / "tts_models",
]


def _find_tts_models() -> tuple[Path, Path] | None:
    for root in DEFAULT_TTS_MODEL_DIRS:
        if not root or not root.exists():
            continue
        baker = root / "matcha-icefall-zh-baker"
        voc22 = root / "vocos-22khz-univ.onnx"
        if baker.is_dir() and voc22.is_file():
            return baker, voc22
    return None


def _get_ffmpeg_exe() -> str:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def is_video_gen_available() -> bool:
    try:
        import sherpa_onnx  # noqa: F401
        return _find_tts_models() is not None
    except Exception:
        return False


def _get_tts():
    global _TTS_INSTANCE, _TTS_SR
    with _TTS_LOCK:
        if _TTS_INSTANCE is not None:
            return _TTS_INSTANCE
        import sherpa_onnx

        found = _find_tts_models()
        if not found:
            raise RuntimeError("未找到本地神经网络语音模型 matcha-icefall-zh-baker，请确认 D:\\AntigravityProjects\\.tts-models 目录完整。")
        baker_dir, voc_path = found
        model_onnx = next(baker_dir.glob("*.onnx"))
        fsts = ",".join(
            str(baker_dir / f) for f in ("date.fst", "number.fst", "phone.fst") if (baker_dir / f).exists()
        )
        cfg = sherpa_onnx.OfflineTtsConfig(
            model=sherpa_onnx.OfflineTtsModelConfig(
                matcha=sherpa_onnx.OfflineTtsMatchaModelConfig(
                    acoustic_model=str(model_onnx),
                    vocoder=str(voc_path),
                    lexicon=str(baker_dir / "lexicon.txt"),
                    tokens=str(baker_dir / "tokens.txt"),
                    dict_dir=str(baker_dir / "dict") if (baker_dir / "dict").is_dir() else "",
                ),
                num_threads=4,
                provider="cpu",
            ),
            rule_fsts=fsts,
            max_num_sentences=1,
        )
        _TTS_INSTANCE = sherpa_onnx.OfflineTts(cfg)
        _TTS_SR = _TTS_INSTANCE.sample_rate
        return _TTS_INSTANCE


# ---------------------------------------------------------------------------
# Text Cleaning & Conversational Script Builder
# ---------------------------------------------------------------------------
_ABBR_ZH = [
    (r"\bfMRI\b", "功能磁共振"),
    (r"\bEEG\b", "脑电"),
    (r"\bMEG\b", "脑磁图"),
    (r"\bTMS\b", "经颅磁刺激"),
    (r"\bERP\b", "事件相关电位"),
    (r"\bBOLD\b", "血氧依赖信号"),
    (r"\bDMN\b", "默认模式网络"),
    (r"\bCEN\b", "中央执行网络"),
    (r"\bSN\b", "突显网络"),
    (r"\bIOR\b", "返回抑制"),
    (r"\bCTT\b", "经典测验理论"),
    (r"\bIRT\b", "项目反应理论"),
    (r"\bICC\b", "项目特征曲线"),
    (r"\bGT\b", "概化理论"),
    (r"\bZPD\b", "最近发展区"),
    (r"\bSEM\b", "测量标准误"),
    (r"\bKR-?20\b", "库德理查森公式"),
    (r"\bMMPI\b", "明尼苏达多相人格测验"),
    (r"\bWAIS\b", "韦氏成人智力量表"),
    (r"\bWISC\b", "韦氏儿童智力量表"),
    (r"\bIQ\b", "智商"),
    (r"\bBCI\b", "脑机接口"),
    (r"\bVR\b", "虚拟现实"),
    (r"\bLAD\b", "语言获得器"),
    (r"\bPDP\b", "并行分布加工"),
    (r"\bLTP\b", "长时程增强"),
    (r"\bADHD\b", "注意缺陷多动障碍"),
    (r"\bPPT\b", "课件"),
    (r"\bS-R\b", "刺激与反应"),
    (r"\bH\.M\.", "知名病例艾奇艾姆"),
    (r"\bK\.F\.", "病例凯艾夫"),
    (r"\bLibet\b", "里贝特"),
    (r"\bSoon\b", "孙教授"),
    (r"\bStroop\b", "斯特鲁普"),
    (r"\bBaddeley\b", "巴德利"),
    (r"\bPiaget\b", "皮亚杰"),
    (r"\bVygotsky\b", "维果茨基"),
    (r"\bErikson\b", "埃里克森"),
    (r"\bKohlberg\b", "科尔伯格"),
    (r"\bAinsworth\b", "安斯沃斯"),
    (r"\bBowlby\b", "鲍尔比"),
    (r"\bCronbach\b", "克隆巴赫"),
    (r"\bSpearman\b", "斯皮尔曼"),
    (r"\bvs\.?\b", "对比"),
    (r"\bVS\.?\b", "对比"),
]


def clean_display_text(s: str) -> str:
    """Clean markdown/LaTeX into neat readable text for visual cards."""
    t = (s or "").strip()
    t = re.sub(r"\$\$([^$]+)\$\$", lambda m: _latex_to_plain(m.group(1)), t)
    t = re.sub(r"\$([^$]+)\$", lambda m: _latex_to_plain(m.group(1)), t)
    t = t.replace("**", "").replace("`", "")
    t = re.sub(r"\s+", " ", t).strip()
    return t


def _latex_to_plain(expr: str) -> str:
    e = expr.replace(r"\pm", "±").replace(r"\times", "×").replace(r"\alpha", "α").replace(r"\theta", "θ")
    e = e.replace(r"\sigma", "σ").replace(r"\mu", "μ").replace(r"\rho", "ρ").replace(r"\%", "%")
    e = re.sub(r"\\text\{([^}]+)\}", r"\1", e)
    e = re.sub(r"\\frac\{([^}]+)\}\{([^}]+)\}", r"\1/\2", e)
    e = re.sub(r"\\[a-zA-Z]+", "", e)
    e = e.replace("{", "").replace("}", "")
    return e.strip()


def clean_for_speech(s: str) -> str:
    """Convert raw academic text into 100% fluent spoken Mandarin for Matcha-ZH-Baker."""
    t = (s or "").strip()
    # Remove LaTeX formulas cleanly
    t = re.sub(r"\$\$[^$]+\$\$", "核心公式", t)
    t = re.sub(r"\$7\s*\\pm\s*2\$", "七加减二", t)
    t = re.sub(r"\$[^$]+\$", "", t)
    t = t.replace("**", "").replace("`", "").replace("#", "").replace("…", "").replace("...", "")
    # Convert percentages cleanly to natural spoken Mandarin (e.g., 71% -> 百分之七十一)
    t = re.sub(r"(\d+(?:\.\d+)?)\s*%", lambda m: f"百分之{m.group(1)}", t)
    # Remove parenthesized purely-English/alphanumeric glosses like (Working Memory) or (RSVP/30 ms)
    t = re.sub(r"[（(][A-Za-z0-9\s\-,/&\.':;+%±–—]+[）)]", "", t)
    # Handle C0/C1/C2, 1PL/2PL/3PL, P300, N400 gracefully
    t = re.sub(r"\bC0\b", "零级加工", t)
    t = re.sub(r"\bC1\b", "一级意识", t)
    t = re.sub(r"\bC2\b", "二级元认知", t)
    t = re.sub(r"\b1PL\b", "单参数模型", t)
    t = re.sub(r"\b2PL\b", "双参数模型", t)
    t = re.sub(r"\b3PL\b", "三参数模型", t)
    t = re.sub(r"\bP300\b", "皮三百成分", t)
    t = re.sub(r"\bN400\b", "恩四百成分", t)
    t = re.sub(r"\bN170\b", "恩一百七十成分", t)
    t = re.sub(r"\bRSVP\b", "快速序列视觉呈现", t)
    for pat, repl in _ABBR_ZH:
        t = re.sub(pat, repl, t)
    # Remove standalone alphanumeric tokens like "30 ms" -> "三十毫秒"
    t = re.sub(r"(\d+)\s*ms\b", r"\1毫秒", t, flags=re.IGNORECASE)
    t = re.sub(r"(\d+)\s*s\b", r"\1秒", t)
    # Replace arrows and special symbols cleanly (zero OOV!)
    t = t.replace("→", "，接着").replace("->", "，接着").replace("/", "和").replace("｜", "，").replace("|", "，")
    t = t.replace("·", "，").replace("•", "，").replace("+", "加").replace("±", "加减").replace("=", "等于")
    t = t.replace("“", "").replace("”", "").replace('"', "").replace("'", "")
    t = t.replace("（", "，").replace("）", "，").replace("(", "，").replace(")", "，")
    t = t.replace("①", "第一，").replace("②", "第二，").replace("③", "第三，").replace("④", "第四，")
    t = t.replace("⑤", "第五，").replace("⑥", "第六，")
    t = re.sub(r"[A-Za-z_]+", "", t)
    t = re.sub(r"[【】\[\]<>《》~^*%]", "", t)
    # Clean dangling lone punctuation or repeated commas
    t = re.sub(r"([，。！？；、：\-—])\1+", r"\1", t)
    t = re.sub(r"[，、：；]\s*[，、：；]", "，", t)
    t = re.sub(r"\s+", "", t)
    t = t.strip("，、；：。-— ")
    return t


def split_speech_chunks(text: str, max_chars: int = 24) -> list[str]:
    """Split fluent Mandarin narration into short subtitle-friendly spoken sentences."""
    clean = clean_for_speech(text)
    if not clean:
        return []
    raw_parts = re.split(r"(?<=[。！？；])", clean)
    chunks: list[str] = []
    for part in raw_parts:
        part = part.strip(" ，、")
        if not part:
            continue
        if len(part) <= max_chars:
            chunks.append(part)
        else:
            sub_parts = re.split(r"(?<=[，、：])", part)
            buf = ""
            for sp in sub_parts:
                sp = sp.strip()
                if not sp:
                    continue
                if len(buf) + len(sp) <= max_chars:
                    buf += sp
                else:
                    if buf:
                        chunks.append(buf.strip("，、"))
                    if len(sp) > max_chars:
                        # Hard-slice overly long run-on clause safely
                        for i in range(0, len(sp), max_chars):
                            seg = sp[i : i + max_chars].strip("，、")
                            if seg:
                                chunks.append(seg)
                        buf = ""
                    else:
                        buf = sp
            if buf:
                chunks.append(buf.strip("，、"))
    return [c for c in chunks if len(c) >= 2]


def parse_bilingual_point(raw: str) -> dict[str, str]:
    """Parse '**中文标题 (English Term)**：精简解释' into structured visual card fields."""
    m = re.match(r"^\*\*([^*]+)\*\*[：:]\s*(.*)$", raw.strip())
    if m:
        head = m.group(1).strip()
        body = clean_display_text(m.group(2))
    else:
        parts = re.split(r"[：:]", clean_display_text(raw), maxsplit=1)
        head = parts[0].strip()
        body = parts[1].strip() if len(parts) > 1 else ""

    en_tag = ""
    m_en = re.search(r"[（(]([A-Za-z][A-Za-z0-9\s\-,/&\.':]{2,42})[）)]", head)
    if m_en:
        en_tag = m_en.group(1).strip()
        head = (head[: m_en.start()] + head[m_en.end() :]).strip()

    # Short crisp visual sentence (break cleanly at punctuation, never mid-word)
    clauses = [c.strip() for c in re.split(r"[。；]", body) if c.strip()]
    first_sent = clauses[0] if clauses else ""
    if len(first_sent) > 48:
        sub = [c.strip() for c in re.split(r"[，、：]", first_sent) if c.strip()]
        acc = ""
        for sc in sub:
            if len(acc) + len(sc) + 1 <= 48:
                acc = (acc + "，" + sc) if acc else sc
            else:
                break
        first_sent = acc if len(acc) >= 10 else first_sent[:46]
    return {
        "title": head[:22],
        "en": en_tag[:32],
        "desc": first_sent,
        "full_body": body,
    }


def _split_zh_en(raw: str) -> tuple[str, str]:
    """Split '阈下启动 (Subliminal Priming)' cleanly into (zh, en) so English never wraps mid-word."""
    txt = clean_display_text(raw)
    m = re.search(r"[（(]([A-Za-z][^）)]{2,44})[）)]", txt)
    if m:
        en = m.group(1).strip()
        zh = (txt[: m.start()] + txt[m.end() :]).strip(" ，/·")
        return zh or txt, en
    return txt, ""


def extract_template_steps(template: str) -> list[str]:
    txt = clean_display_text(template)
    # Try splitting by ① ② ③ or numbered steps or arrows
    if "①" in txt and "②" in txt:
        segs = re.split(r"[①②③④⑤]", txt)
        steps = [s.strip(" ；。，：:") for s in segs[1:] if len(s.strip()) >= 4]
        if len(steps) >= 2:
            return [s[:54] + ("…" if len(s) > 54 else "") for s in steps[:3]]
    if "→" in txt:
        segs = [s.strip(" ；。，：:") for s in txt.split("→") if len(s.strip()) >= 4]
        if len(segs) >= 2:
            return [s[:54] + ("…" if len(s) > 54 else "") for s in segs[:3]]
    sents = [s.strip() for s in re.split(r"[。\n；]", txt) if len(s.strip()) >= 6]
    if not sents:
        return ["先写核心机制定义（附英文关键词）", "逐条列出经典实验范式或公式依据", "结合题干情境给出明确考场结论"]
    return [s[:54] + ("…" if len(s) > 54 else "") for s in sents[:3]]


# ---------------------------------------------------------------------------
# Color Themes & Font Loader
# ---------------------------------------------------------------------------
ACCENT_PALETTES = {
    "mint": {
        "bg_top": (14, 28, 26),
        "bg_bot": (17, 16, 15),
        "glow_a": (45, 178, 150),
        "glow_b": (240, 139, 126),
        "accent": (99, 217, 188),
        "accent_deep": (19, 106, 90),
        "pill_bg": (22, 52, 46),
        "card_bg": (28, 32, 31),
        "card_hi": (31, 56, 50),
    },
    "coral": {
        "bg_top": (34, 21, 20),
        "bg_bot": (17, 16, 15),
        "glow_a": (235, 126, 112),
        "glow_b": (251, 210, 75),
        "accent": (255, 164, 148),
        "accent_deep": (166, 60, 46),
        "pill_bg": (58, 32, 29),
        "card_bg": (34, 29, 28),
        "card_hi": (58, 36, 33),
    },
    "sky": {
        "bg_top": (15, 28, 37),
        "bg_bot": (16, 17, 20),
        "glow_a": (108, 194, 232),
        "glow_b": (79, 191, 166),
        "accent": (136, 208, 238),
        "accent_deep": (26, 92, 121),
        "pill_bg": (22, 45, 58),
        "card_bg": (26, 31, 36),
        "card_hi": (29, 50, 64),
    },
    "amber": {
        "bg_top": (34, 28, 16),
        "bg_bot": (17, 16, 15),
        "glow_a": (247, 210, 94),
        "glow_b": (240, 139, 126),
        "accent": (247, 210, 94),
        "accent_deep": (138, 96, 10),
        "pill_bg": (52, 43, 21),
        "card_bg": (33, 30, 25),
        "card_hi": (54, 46, 28),
    },
    "rose": {
        "bg_top": (35, 18, 28),
        "bg_bot": (17, 16, 15),
        "glow_a": (235, 92, 140),
        "glow_b": (136, 208, 238),
        "accent": (255, 134, 175),
        "accent_deep": (156, 18, 64),
        "pill_bg": (56, 24, 38),
        "card_bg": (34, 27, 31),
        "card_hi": (56, 31, 43),
    },
}


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\msyh.ttc"]
        if bold
        else [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"]
    )
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int, max_lines: int = 3) -> list[str]:
    lines: list[str] = []
    cur = ""
    for ch in text:
        if ch == "\n":
            if cur:
                lines.append(cur)
                cur = ""
            continue
        test = cur + ch
        if draw.textlength(test, font=font) <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = ch
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    if len(lines) == max_lines and len("".join(lines)) < len(text.replace("\n", "")):
        lines[-1] = lines[-1][:-1] + "…"
    return lines


def _ease_out(t: float) -> float:
    x = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - x) ** 3


def _build_studio_bg(w: int, h: int, pal: dict) -> Image.Image:
    """Create a rich, warm studio dark gradient backdrop with subtle architectural dot grid."""
    y = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]

    top = np.array(pal["bg_top"], dtype=np.float32)
    bot = np.array(pal["bg_bot"], dtype=np.float32)
    img = top * (1.0 - y[..., None]) + bot * y[..., None]

    # Ambient radial glow A (top-left) & glow B (bottom-right)
    ga = np.exp(-(((x - 0.14) / 0.42) ** 2 + ((y - 0.12) / 0.48) ** 2))
    gb = np.exp(-(((x - 0.88) / 0.45) ** 2 + ((y - 0.88) / 0.50) ** 2))
    col_a = np.array(pal["glow_a"], dtype=np.float32)
    col_b = np.array(pal["glow_b"], dtype=np.float32)
    img = img + ga[..., None] * col_a * 0.22 + gb[..., None] * col_b * 0.14

    arr = np.clip(img, 0, 255).astype(np.uint8)
    base = Image.fromarray(arr, mode="RGB")

    # Subtle architectural dot grid
    draw = ImageDraw.Draw(base, "RGBA")
    for gx in range(44, w, 44):
        for gy in range(88, h - 80, 44):
            draw.ellipse((gx - 1, gy - 1, gx + 1, gy + 1), fill=(255, 255, 255, 16))
    return base


# ---------------------------------------------------------------------------
# Ambient Warm Acoustic Pad + Scene Transition Chime
# ---------------------------------------------------------------------------
def _synthesize_ambient_bed(total_samples: int, sr: int, scene_starts_sec: list[float]) -> np.ndarray:
    t = np.arange(total_samples, dtype=np.float32) / float(sr)
    # Warm floating lo-fi chord progression (Cmaj7 -> Am7 -> Fmaj7 -> G6, 4s each)
    chords = [
        [261.63, 329.63, 392.00, 493.88],  # Cmaj7
        [220.00, 261.63, 329.63, 392.00],  # Am7
        [174.61, 220.00, 261.63, 329.63],  # Fmaj7
        [196.00, 246.94, 293.66, 329.63],  # G6
    ]
    chord_dur = 4.5
    bed = np.zeros(total_samples, dtype=np.float32)
    n_chords = int(math.ceil(total_samples / (chord_dur * sr))) + 1
    for ci in range(n_chords):
        start_i = int(ci * chord_dur * sr)
        end_i = min(total_samples, int((ci + 1) * chord_dur * sr))
        if start_i >= total_samples:
            break
        seg_t = t[start_i:end_i] - (ci * chord_dur)
        dur = (end_i - start_i) / float(sr)
        # Smooth crossfade bell envelope
        env = np.sin(np.pi * np.clip(seg_t / max(0.1, dur), 0.0, 1.0)) ** 0.7
        freqs = chords[ci % len(chords)]
        sig = np.zeros_like(seg_t)
        for f in freqs:
            sig += np.sin(2.0 * np.pi * f * seg_t) * 0.18
            sig += np.sin(2.0 * np.pi * (f * 0.5) * seg_t) * 0.08
        bed[start_i:end_i] += sig * env

    # Global soft fade-in / fade-out
    fi = min(int(1.2 * sr), total_samples)
    fo = min(int(1.8 * sr), total_samples)
    if fi > 0:
        bed[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 0:
        bed[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)

    # Subtle background level (-26 dB relative to voice)
    bed *= 0.055

    # Soft marimba transition pluck at each scene switch
    for st in scene_starts_sec[1:]:
        idx = int(st * sr)
        plen = int(0.16 * sr)
        if 0 <= idx < total_samples - plen:
            pt = np.arange(plen, dtype=np.float32) / float(sr)
            pluck = (np.sin(2 * np.pi * 587.33 * pt) + 0.45 * np.sin(2 * np.pi * 880.0 * pt)) * np.exp(-pt * 24.0)
            bed[idx : idx + plen] += pluck * 0.075
    return bed


# ---------------------------------------------------------------------------
# Main Video Render Entrypoint
# ---------------------------------------------------------------------------
def render_lesson_video(
    lesson: dict,
    slides: list[dict],
    out_mp4: Path,
    out_poster: Path | None = None,
    accent: str = "mint",
    static_root: Path | None = None,
    user_uploads_root: Path | None = None,
) -> dict:
    """Render a full studio HD MP4 explainer video + cover poster for a micro-lesson."""
    tts = _get_tts()
    sr = tts.sample_rate
    pal = ACCENT_PALETTES.get(accent, ACCENT_PALETTES["mint"])

    course = lesson.get("course", "专业课")
    topic = lesson.get("topic", "核心考点")
    priority = lesson.get("exam_priority", "核心必考")
    summary_disp = clean_display_text(lesson.get("plain_summary", ""))
    summary_sents = [s.strip() for s in re.split(r"[。！？]", summary_disp) if len(s.strip()) >= 8]
    hook_disp = summary_sents[0] if summary_sents else f"一分钟抓住「{topic}」全部必考拿分点"
    if len(hook_disp) > 56:
        sub_h = [c.strip() for c in re.split(r"[，：]", hook_disp) if c.strip()]
        acc_h = ""
        for sh in sub_h:
            if len(acc_h) + len(sh) + 1 <= 56:
                acc_h = (acc_h + "，" + sh) if acc_h else sh
            else:
                break
        hook_disp = acc_h if len(acc_h) >= 12 else hook_disp[:55]

    parsed_points = [parse_bilingual_point(p) for p in (lesson.get("bilingual_key_points") or [])[:3]]
    if not parsed_points:
        parsed_points = [{"title": topic, "en": "", "desc": hook_disp, "full_body": hook_disp}]

    # Locate best local slide image file if available
    slide_img_pil: Image.Image | None = None
    slide_meta: dict | None = None
    for sl in slides:
        u = sl.get("url", "")
        cand_path: Path | None = None
        if u.startswith("/static/user/") and user_uploads_root:
            cand_path = user_uploads_root / u[len("/static/user/") :]
        elif u.startswith("/static/") and static_root:
            cand_path = static_root / u[len("/static/") :]
        if cand_path and cand_path.is_file():
            try:
                slide_img_pil = Image.open(cand_path).convert("RGB")
                slide_meta = sl
                break
            except Exception:
                pass

    conf_pairs = lesson.get("confusable_pairs") or []
    conf = conf_pairs[0] if conf_pairs else None
    template_steps = extract_template_steps(lesson.get("exam_template", ""))

    # ---------------- Build 5 Choreographed Acts & Narrations ----------------
    acts: list[dict] = []

    # Act 1: Title & Hook
    hook_speech = f"这一讲，我们用一分钟彻底搞懂{course}的{topic}。" + hook_disp
    acts.append({
        "kind": "intro",
        "nav": "01 破题",
        "tag": f"{course} · {priority}",
        "title": topic,
        "hook": hook_disp,
        "chunks": split_speech_chunks(hook_speech, max_chars=24)[:3],
    })

    # Act 2: Staggered Mechanism Cards (synced per card!)
    pt_chunks: list[tuple[str, int]] = []
    pt_lead = f"本讲考试最核心的{len(parsed_points)}个得分点，一定要记牢。"
    for c in split_speech_chunks(pt_lead, 24):
        pt_chunks.append((c, -1))
    for pi, p in enumerate(parsed_points):
        spoken = f"第{pi + 1}点，{p['title']}。{p['desc']}"
        for c in split_speech_chunks(spoken, 24)[:2]:
            pt_chunks.append((c, pi))
    acts.append({
        "kind": "points",
        "nav": "02 机制",
        "tag": "CORE MECHANISM · 核心得分点",
        "points": parsed_points,
        "tagged_chunks": pt_chunks,
    })

    # Act 3: HD Slide Spotlight (when slide exists)
    if slide_img_pil is not None and slide_meta is not None:
        cap_clean = clean_display_text(slide_meta.get("caption", "核心实验与图示"))
        ocr_clean = clean_display_text(slide_meta.get("ocr_snippet", ""))[:65]
        sl_speech = f"来看当期课件的核心原图，{cap_clean}。{ocr_clean}"
        acts.append({
            "kind": "slide",
            "nav": "03 图解",
            "tag": f"HD SLIDE · {slide_meta.get('source_lecture', '原版课件')}",
            "caption": cap_clean,
            "ocr": ocr_clean,
            "img": slide_img_pil,
            "chunks": split_speech_chunks(sl_speech, 24)[:3],
        })

    # Act 4: Red vs Blue Confusable Clash Card
    if conf:
        a_disp = clean_display_text(conf.get("a", ""))
        b_disp = clean_display_text(conf.get("b", ""))
        diff_disp = clean_display_text(conf.get("diff", ""))
        diff_short = re.split(r"[。；]", diff_disp)[0].strip()
        if len(diff_short) > 64:
            diff_short = diff_short[:63] + "…"
        vs_speech = f"考场最容易混淆的一对概念，是{a_disp}对比{b_disp}。区分秘诀：{diff_short}"
        acts.append({
            "kind": "clash",
            "nav": "04 防混",
            "tag": "EXAM TRAP · 易混红蓝对撞",
            "a": a_disp,
            "b": b_disp,
            "diff": diff_short,
            "chunks": split_speech_chunks(vs_speech, 24)[:3],
        })

    # Act 5: Exam Scoring Blueprint (Step 1 -> Step 2 -> Step 3)
    tp_chunks: list[tuple[str, int]] = []
    for c in split_speech_chunks("最后背熟考场满分答题骨架，闭卷直接分条套用。", 24):
        tp_chunks.append((c, -1))
    for si, st_txt in enumerate(template_steps):
        for c in split_speech_chunks(f"第{si + 1}步，{st_txt}", 24)[:2]:
            tp_chunks.append((c, si))
    for c in split_speech_chunks("本讲精讲结束，马上刷两道变式题把分数锁死吧！", 24):
        tp_chunks.append((c, len(template_steps)))
    acts.append({
        "kind": "template",
        "nav": "05 绝杀",
        "tag": "EXAM BLUEPRINT · 闭卷拿分骨架",
        "steps": template_steps,
        "tagged_chunks": tp_chunks,
    })

    # ---------------- Synthesize Neural Voice Track & Exact Timestamps ----------------
    audio_segments: list[np.ndarray] = []
    subtitles: list[dict] = []  # {start, end, text, act_idx, highlight_idx}
    scene_spans: list[dict] = []  # {act_idx, start, end}
    cursor_sec = 0.35
    audio_segments.append(np.zeros(int(0.35 * sr), dtype=np.float32))

    def _speak_piece(txt: str, act_i: int, hi_idx: int) -> None:
        nonlocal cursor_sec
        clean_t = clean_for_speech(txt)
        if len(clean_t) < 2:
            return
        gen = tts.generate(clean_t, sid=0, speed=1.02)
        arr = np.asarray(gen.samples, dtype=np.float32)
        if arr.size == 0:
            return
        # Trim leading/trailing near-silence for crisp rhythm
        nz = np.where(np.abs(arr) > 0.008)[0]
        if nz.size > 0:
            s0 = max(0, int(nz[0]) - int(0.04 * sr))
            s1 = min(arr.size, int(nz[-1]) + int(0.06 * sr))
            arr = arr[s0:s1]
        dur = arr.size / float(sr)
        subtitles.append({
            "start": cursor_sec,
            "end": cursor_sec + dur,
            "text": clean_t,
            "act_idx": act_i,
            "highlight_idx": hi_idx,
        })
        audio_segments.append(arr)
        cursor_sec += dur
        gap = np.zeros(int(0.18 * sr), dtype=np.float32)
        audio_segments.append(gap)
        cursor_sec += 0.18

    for ai, act in enumerate(acts):
        s_start = cursor_sec
        if "tagged_chunks" in act:
            for ch_txt, hi in act["tagged_chunks"]:
                _speak_piece(ch_txt, ai, hi)
        else:
            for ci, ch_txt in enumerate(act.get("chunks") or []):
                _speak_piece(ch_txt, ai, ci)
        # Brief breathing gap between acts
        pad_s = 0.35 if ai < len(acts) - 1 else 0.75
        audio_segments.append(np.zeros(int(pad_s * sr), dtype=np.float32))
        cursor_sec += pad_s
        scene_spans.append({"act_idx": ai, "start": s_start, "end": cursor_sec})

    voice_track = np.concatenate(audio_segments)
    # Normalize voice cleanly to -2 dBFS peak
    peak = float(np.max(np.abs(voice_track))) if voice_track.size else 1.0
    if peak > 1e-4:
        voice_track = voice_track * (0.82 / peak)

    bed = _synthesize_ambient_bed(voice_track.size, sr, [sp["start"] for sp in scene_spans])
    mixed = np.clip(voice_track + bed, -0.98, 0.98)
    total_dur = mixed.size / float(sr)

    # Compute per-frame RMS energy (20fps — silky smooth motion graphics + 20% faster encode & smaller MP4)
    fps = 20
    total_frames = max(1, int(math.ceil(total_dur * fps)))
    spf = int(sr / fps)
    rms_env = np.zeros(total_frames, dtype=np.float32)
    for fi in range(total_frames):
        seg = voice_track[fi * spf : (fi + 1) * spf]
        if seg.size > 0:
            rms_env[fi] = min(1.0, float(np.sqrt(np.mean(seg * seg))) * 5.2)
    # Smooth envelope lightly
    for fi in range(1, total_frames):
        rms_env[fi] = 0.55 * rms_env[fi] + 0.45 * rms_env[fi - 1]

    # ---------------- Preload Fonts & Studio Background ----------------
    W, H = 1280, 720
    bg_base = _build_studio_bg(W, H, pal)
    f_badge = _load_font(17, bold=True)
    f_nav = _load_font(15, bold=True)
    f_hero = _load_font(54, bold=True)
    f_h2 = _load_font(34, bold=True)
    f_card_t = _load_font(24, bold=True)
    f_card_en = _load_font(16, bold=True)
    f_body = _load_font(21, bold=False)
    f_small = _load_font(17, bold=False)
    f_sub = _load_font(24, bold=True)

    # Pre-scale slide image for Ken-Burns zoom if present
    prepared_slides: dict[int, Image.Image] = {}
    for ai, act in enumerate(acts):
        if act["kind"] == "slide":
            im = act["img"]
            # Fit cleanly into 730x410 container
            im_ratio = im.width / max(1, im.height)
            box_w, box_h = 740, 416
            if im_ratio >= box_w / box_h:
                nw = box_w
                nh = int(box_w / im_ratio)
            else:
                nh = box_h
                nw = int(box_h * im_ratio)
            prepared_slides[ai] = im.resize((int(nw * 1.12), int(nh * 1.12)), Image.Resampling.LANCZOS)

    def _draw_chrome(img: Image.Image, t_sec: float, act_idx: int, eq_val: float, sub_text: str) -> None:
        d = ImageDraw.Draw(img, "RGBA")
        # Top chapter timeline bar (5 pills)
        n_acts = len(acts)
        bar_x0, bar_x1 = 56, 1080
        gap = 12
        seg_w = (bar_x1 - bar_x0 - gap * (n_acts - 1)) / n_acts
        for i, sp in enumerate(scene_spans):
            x0 = int(bar_x0 + i * (seg_w + gap))
            x1 = int(x0 + seg_w)
            d.rounded_rectangle((x0, 26, x1, 33), radius=4, fill=(255, 255, 255, 36))
            if i < act_idx:
                fill_w = x1 - x0
            elif i == act_idx:
                frac = (t_sec - sp["start"]) / max(0.1, sp["end"] - sp["start"])
                fill_w = int((x1 - x0) * max(0.0, min(1.0, frac)))
            else:
                fill_w = 0
            if fill_w > 3:
                d.rounded_rectangle((x0, 26, x0 + fill_w, 33), radius=4, fill=(*pal["accent"], 255))
            lbl_col = (*pal["accent"], 255) if i == act_idx else (220, 214, 208, 130)
            d.text((x0 + 2, 40), acts[i]["nav"], font=f_nav, fill=lbl_col)

        # Top-right live 7-bar voice equalizer + brand pill
        eq_x = 1112
        d.rounded_rectangle((eq_x - 14, 20, 1228, 56), radius=18, fill=(255, 255, 255, 18), outline=(255, 255, 255, 34))
        weights = [0.45, 0.78, 1.0, 0.85, 0.96, 0.68, 0.42]
        for bi, wgt in enumerate(weights):
            wobble = 0.72 + 0.28 * math.sin(t_sec * 11.0 + bi * 1.15)
            bh = int(4 + 20 * eq_val * wgt * wobble)
            bx = eq_x + bi * 14
            by = 38 - bh // 2
            d.rounded_rectangle((bx, by, bx + 7, by + bh), radius=3, fill=(*pal["accent"], 235))

        # Bottom broadcast subtitle pill (crisp, centered, 1 line)
        if sub_text:
            tw = d.textlength(sub_text, font=f_sub)
            px = 28
            rx0 = max(48, int((W - tw) / 2 - px))
            rx1 = min(W - 48, int((W + tw) / 2 + px))
            d.rounded_rectangle((rx0, 640, rx1, 692), radius=26, fill=(10, 10, 10, 208), outline=(*pal["accent"], 85), width=1)
            tx = int((W - tw) / 2)
            d.text((tx, 650), sub_text, font=f_sub, fill=(250, 247, 243, 255))

    def _render_frame(fi: int, force_act: int | None = None, force_local_t: float | None = None) -> Image.Image:
        t_sec = fi / float(fps)
        act_idx = force_act if force_act is not None else 0
        local_t = force_local_t if force_local_t is not None else 0.0
        if force_act is None:
            for sp in scene_spans:
                if sp["start"] <= t_sec <= sp["end"] or sp == scene_spans[-1]:
                    act_idx = sp["act_idx"]
                    local_t = max(0.0, t_sec - sp["start"])
                    break

        active_sub = ""
        hi_idx = 0
        if force_act is None:
            for sb in subtitles:
                if sb["start"] - 0.06 <= t_sec <= sb["end"] + 0.14:
                    active_sub = sb["text"]
                    hi_idx = sb["highlight_idx"]
                    break
                if sb["act_idx"] == act_idx and sb["start"] <= t_sec:
                    hi_idx = sb["highlight_idx"]

        frame = bg_base.copy()
        d = ImageDraw.Draw(frame, "RGBA")
        act = acts[act_idx]
        anim = _ease_out(local_t / 0.55)

        if act["kind"] == "intro":
            # Tag pill
            tag = act["tag"]
            tw = d.textlength(tag, font=f_badge)
            py = int(138 + (1 - anim) * 20)
            d.rounded_rectangle((84, py, int(84 + tw + 36), py + 38), radius=19, fill=(*pal["pill_bg"], 235), outline=(*pal["accent"], 180), width=1)
            d.text((102, py + 8), tag, font=f_badge, fill=(*pal["accent"], 255))

            # Giant crisp title
            ty = int(204 + (1 - anim) * 28)
            title_lines = _wrap_text(d, act["title"], f_hero, 1080, max_lines=2)
            for li, ln in enumerate(title_lines):
                d.text((84, ty + li * 70), ln, font=f_hero, fill=(252, 249, 245, 255))

            # Animated accent underline bar
            bar_y = ty + len(title_lines) * 70 + 18
            bar_w = int(240 * _ease_out(local_t / 0.75))
            d.rounded_rectangle((84, bar_y, 84 + max(12, bar_w), bar_y + 6), radius=3, fill=(*pal["accent"], 255))

            # Crisp 2-line hook card
            cy = bar_y + 34 + int((1 - _ease_out((local_t - 0.15) / 0.55)) * 22)
            d.rounded_rectangle((84, cy, 1196, cy + 128), radius=24, fill=(*pal["card_bg"], 220), outline=(255, 255, 255, 34), width=1)
            d.rounded_rectangle((84, cy, 92, cy + 128), radius=4, fill=(*pal["accent"], 255))
            hook_lines = _wrap_text(d, act["hook"], f_body, 1050, max_lines=2)
            for li, ln in enumerate(hook_lines):
                d.text((120, cy + 28 + li * 38), ln, font=f_body, fill=(235, 229, 222, 255))

        elif act["kind"] == "points":
            d.text((76, 94), act["tag"], font=f_badge, fill=(*pal["accent"], 255))
            d.text((76, 122), f"三大核心得分点 · {topic}", font=f_h2, fill=(252, 249, 245, 255))

            pts = act["points"]
            start_y = 186
            card_h = 128
            gap_y = 18
            for pi, pt in enumerate(pts):
                c_anim = _ease_out((local_t - pi * 0.16) / 0.45)
                y0 = int(start_y + pi * (card_h + gap_y) + (1 - c_anim) * 28)
                is_hi = hi_idx == pi
                bg_c = pal["card_hi"] if is_hi else pal["card_bg"]
                out_c = (*pal["accent"], 240) if is_hi else (255, 255, 255, 32)
                d.rounded_rectangle((76, y0, 1204, y0 + card_h), radius=22, fill=(*bg_c, 235), outline=out_c, width=2 if is_hi else 1)

                # Number circle
                num_bg = (*pal["accent"], 255) if is_hi else (*pal["pill_bg"], 255)
                num_fg = (16, 18, 17, 255) if is_hi else (*pal["accent"], 255)
                d.ellipse((100, y0 + 34, 156, y0 + 90), fill=num_bg)
                d.text((114, y0 + 47), f"0{pi + 1}", font=f_card_t, fill=num_fg)

                # Headline + English tag pill
                d.text((180, y0 + 22), pt["title"], font=f_card_t, fill=(252, 249, 245, 255))
                if pt["en"]:
                    t_end = 180 + int(d.textlength(pt["title"], font=f_card_t)) + 16
                    ew = int(d.textlength(pt["en"], font=f_card_en))
                    if t_end + ew + 28 < 1180:
                        d.rounded_rectangle((t_end, y0 + 23, t_end + ew + 22, y0 + 51), radius=14, fill=(*pal["pill_bg"], 255))
                        d.text((t_end + 11, y0 + 27), pt["en"], font=f_card_en, fill=(*pal["accent"], 255))

                # Concise 1-line description
                desc_lines = _wrap_text(d, pt["desc"], f_body, 985, max_lines=2)
                for li, ln in enumerate(desc_lines[:2]):
                    d.text((180, y0 + 62 + li * 28), ln, font=f_small, fill=(218, 212, 206, 245))

        elif act["kind"] == "slide":
            d.text((68, 94), act["tag"], font=f_badge, fill=(*pal["accent"], 255))
            d.text((68, 122), "高清课件原图 · 视觉定位锚点", font=f_h2, fill=(252, 249, 245, 255))

            # Left Ken-Burns animated HD slide card
            box_x, box_y, box_w, box_h = 68, 184, 738, 422
            d.rounded_rectangle((box_x - 4, box_y - 4, box_x + box_w + 4, box_y + box_h + 4), radius=24, fill=(255, 255, 255, 22), outline=(*pal["accent"], 170), width=2)
            base_sl = prepared_slides.get(act_idx)
            if base_sl is not None:
                # Smooth Ken-Burns crop from 1.00x to 1.08x across scene duration
                sp = scene_spans[act_idx]
                prog = min(1.0, local_t / max(1.0, sp["end"] - sp["start"]))
                zoom = 1.0 + 0.08 * prog
                cw = int(base_sl.width / zoom)
                ch = int(base_sl.height / zoom)
                ox = (base_sl.width - cw) // 2
                oy = (base_sl.height - ch) // 2
                cropped = base_sl.crop((ox, oy, ox + cw, oy + ch))
                # Fit into inner box cleanly with white letterbox card
                inner = Image.new("RGB", (box_w, box_h), (255, 255, 255))
                scale = min(box_w / cropped.width, box_h / cropped.height)
                rw, rh = int(cropped.width * scale), int(cropped.height * scale)
                resized = cropped.resize((rw, rh), Image.Resampling.BILINEAR)
                inner.paste(resized, ((box_w - rw) // 2, (box_h - rh) // 2))
                # Round mask
                mask = Image.new("L", (box_w, box_h), 0)
                ImageDraw.Draw(mask).rounded_rectangle((0, 0, box_w, box_h), radius=20, fill=255)
                frame.paste(inner, (box_x, box_y), mask)

            # Right visual callout card
            rx0 = 834
            d.rounded_rectangle((rx0, 184, 1212, 606), radius=24, fill=(*pal["card_bg"], 235), outline=(255, 255, 255, 36), width=1)
            d.rounded_rectangle((rx0 + 24, 210, rx0 + 148, 242), radius=16, fill=(*pal["pill_bg"], 255))
            d.text((rx0 + 40, 216), "核心看图点", font=f_badge, fill=(*pal["accent"], 255))
            cap_lines = _wrap_text(d, act["caption"], f_card_t, 330, max_lines=3)
            for li, ln in enumerate(cap_lines):
                d.text((rx0 + 24, 260 + li * 34), ln, font=f_card_t, fill=(252, 249, 245, 255))
            ocr_y = 276 + len(cap_lines) * 34 + 10
            ocr_lines = _wrap_text(d, act["ocr"] or "把这张图里的核心变量与实验曲线记住，简答题写结论事半功倍。", f_small, 330, max_lines=6)
            for li, ln in enumerate(ocr_lines):
                d.text((rx0 + 24, ocr_y + li * 28), ln, font=f_small, fill=(214, 208, 202, 240))

        elif act["kind"] == "clash":
            d.text((76, 94), act["tag"], font=f_badge, fill=(255, 164, 148, 255))
            d.text((76, 122), "考场最易混概念 · 红蓝对撞辨析", font=f_h2, fill=(252, 249, 245, 255))

            # Left card A (Mint/Sky) — clean separated ZH title + EN subtitle
            a_zh, a_en = _split_zh_en(act["a"])
            lx = int(76 - (1 - anim) * 40)
            d.rounded_rectangle((lx, 192, lx + 528, 434), radius=26, fill=(22, 50, 46, 235), outline=(99, 217, 188, 210), width=2)
            d.rounded_rectangle((lx + 26, 218, lx + 132, 250), radius=16, fill=(99, 217, 188, 45))
            d.text((lx + 42, 224), "概念 A", font=f_badge, fill=(99, 217, 188, 255))
            a_lines = _wrap_text(d, a_zh, f_h2, 470, max_lines=2)
            for li, ln in enumerate(a_lines):
                d.text((lx + 26, 272 + li * 46), ln, font=f_h2, fill=(252, 249, 245, 255))
            if a_en:
                d.text((lx + 26, 282 + len(a_lines) * 46), a_en[:38], font=f_body, fill=(99, 217, 188, 235))

            # Right card B (Coral) — clean separated ZH title + EN subtitle
            b_zh, b_en = _split_zh_en(act["b"])
            rx = int(676 + (1 - anim) * 40)
            d.rounded_rectangle((rx, 192, rx + 528, 434), radius=26, fill=(56, 29, 26, 235), outline=(255, 164, 148, 210), width=2)
            d.rounded_rectangle((rx + 26, 218, rx + 132, 250), radius=16, fill=(255, 164, 148, 45))
            d.text((rx + 42, 224), "概念 B", font=f_badge, fill=(255, 164, 148, 255))
            b_lines = _wrap_text(d, b_zh, f_h2, 470, max_lines=2)
            for li, ln in enumerate(b_lines):
                d.text((rx + 26, 272 + li * 46), ln, font=f_h2, fill=(252, 249, 245, 255))
            if b_en:
                d.text((rx + 26, 282 + len(b_lines) * 46), b_en[:38], font=f_body, fill=(255, 164, 148, 235))

            # Glowing center VS badge
            pulse = int(4 * math.sin(local_t * 5.0))
            d.ellipse((602 - pulse, 276 - pulse, 678 + pulse, 352 + pulse), fill=(247, 210, 94, 255), outline=(20, 18, 17, 255), width=4)
            d.text((619, 297), "VS", font=f_h2, fill=(22, 18, 16, 255))

            # Bottom Gold Distinction Banner
            dy = int(464 + (1 - _ease_out((local_t - 0.25) / 0.5)) * 24)
            d.rounded_rectangle((76, dy, 1204, dy + 142), radius=24, fill=(50, 42, 20, 235), outline=(247, 210, 94, 210), width=2)
            d.text((104, dy + 18), "一秒区分铁律", font=f_badge, fill=(247, 210, 94, 255))
            diff_lines = _wrap_text(d, act["diff"], f_body, 1068, max_lines=2)
            for li, ln in enumerate(diff_lines):
                d.text((104, dy + 52 + li * 34), ln, font=f_body, fill=(252, 249, 245, 255))

        elif act["kind"] == "template":
            d.text((76, 94), act["tag"], font=f_badge, fill=(*pal["accent"], 255))
            d.text((76, 122), "闭卷直接套用 · 三步拿满采分点", font=f_h2, fill=(252, 249, 245, 255))

            steps = act["steps"]
            n_st = len(steps)
            box_w = int((1128 - (n_st - 1) * 32) / n_st)
            for si, st_txt in enumerate(steps):
                s_anim = _ease_out((local_t - si * 0.18) / 0.45)
                x0 = 76 + si * (box_w + 32)
                y0 = int(196 + (1 - s_anim) * 28)
                is_hi = hi_idx == si or hi_idx >= n_st
                bg_c = pal["card_hi"] if is_hi else pal["card_bg"]
                out_c = (*pal["accent"], 240) if is_hi else (255, 255, 255, 36)
                d.rounded_rectangle((x0, y0, x0 + box_w, y0 + 324), radius=26, fill=(*bg_c, 235), outline=out_c, width=2 if is_hi else 1)

                # Step badge
                badge_bg = (*pal["accent"], 255) if is_hi else (*pal["pill_bg"], 255)
                badge_fg = (16, 18, 17, 255) if is_hi else (*pal["accent"], 255)
                d.rounded_rectangle((x0 + 24, y0 + 24, x0 + 132, y0 + 60), radius=18, fill=badge_bg)
                d.text((x0 + 38, y0 + 31), f"STEP 0{si + 1}", font=f_badge, fill=badge_fg)

                st_lines = _wrap_text(d, st_txt, f_card_t, box_w - 48, max_lines=5)
                for li, ln in enumerate(st_lines):
                    d.text((x0 + 24, y0 + 84 + li * 38), ln, font=f_card_t, fill=(250, 247, 243, 255))

                # Connector arrow between step boxes
                if si < n_st - 1:
                    ax = x0 + box_w + 7
                    ay = y0 + 150
                    d.text((ax, ay), "›", font=f_h2, fill=(*pal["accent"], 220))

            # Bottom CTA Strip with crisp vector checkmark badge (no tofu glyph!)
            d.rounded_rectangle((76, 548, 1204, 608), radius=20, fill=(*pal["pill_bg"], 235), outline=(*pal["accent"], 140), width=1)
            d.ellipse((100, 563, 130, 593), fill=(*pal["accent"], 255))
            d.line([(108, 578), (114, 584), (123, 572)], fill=(16, 18, 17, 255), width=3)
            d.text((144, 565), f"《{topic}》精讲完成 · 立即切换到「④ 单元变式闯关」巩固得分！", font=f_body, fill=(*pal["accent"], 255))

        eq_val = float(rms_env[min(fi, total_frames - 1)]) if force_act is None else 0.55
        _draw_chrome(frame, t_sec if force_act is None else 2.0, act_idx, eq_val, active_sub)
        return frame

    # Save crisp cover poster JPG (Act 1 settled frame with play-ready look)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    if out_poster is not None:
        out_poster.parent.mkdir(parents=True, exist_ok=True)
        poster_img = _render_frame(0, force_act=0, force_local_t=1.2)
        poster_img.save(str(out_poster), format="JPEG", quality=86, optimize=True)

    # Write mixed audio to temporary WAV and pipe RGB24 frames straight to FFmpeg
    ffmpeg = _get_ffmpeg_exe()
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "narration.wav"
        pcm16 = (mixed * 32767.0).astype(np.int16)
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm16.tobytes())

        tmp_mp4 = out_mp4.with_suffix(".tmp.mp4")
        cmd = [
            ffmpeg,
            "-y",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}",
            "-r", str(fps),
            "-i", "-",
            "-i", str(wav_path),
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "25",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-c:a", "aac",
            "-b:a", "96k",
            "-ar", "44100",
            "-shortest",
            str(tmp_mp4),
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        assert proc.stdin is not None
        try:
            for fi in range(total_frames):
                fr = _render_frame(fi)
                proc.stdin.write(fr.tobytes())
            proc.stdin.close()
        except Exception:
            proc.kill()
            raise
        err_out = proc.stderr.read().decode("utf-8", errors="ignore") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0 or not tmp_mp4.exists():
            raise RuntimeError(f"FFmpeg 渲染失败 (code={ret}): {err_out[-400:]}")
        tmp_mp4.replace(out_mp4)

    return {
        "ok": True,
        "mp4_path": str(out_mp4),
        "poster_path": str(out_poster) if out_poster else "",
        "duration_sec": round(total_dur, 1),
        "size_kb": round(out_mp4.stat().st_size / 1024, 1),
        "acts": len(acts),
    }
