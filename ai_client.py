"""Zero-dependency Gemini Interactions API client for PsyStudio (ZJU Psychology Exam Trainer)."""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from typing import Any

DEFAULT_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
SUPPORTED_MODELS = [
    {"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash（免费可用 · 默认推荐）"},
    {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite（免费可用 · 极速轻量）"},
    {"id": "gemini-4-carbon", "label": "Gemini 4 Carbon（需付费层 · 最强深度推理）"},
    {"id": "gemini-4-neon", "label": "Gemini 4 Neon（需付费层 · 高效旗舰推理）"},
]

MODEL_ALIASES = {
    "gemini-4-argon": "gemini-4-carbon",
}

INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"

ZJU_TUTOR_SYSTEM = """你是「PsyStudio · 浙大心理学三门课（认知心理学 / 发展心理学 / 心理测量）期末 20 天冲刺」专属 AI 助教（基于 Gemini）。
你的学生零基础、对心理学没有兴趣、目标是在每天 1.5 小时内高效冲击闭卷期末 80–90 分。

回答铁律：
1. **先给结论再给大白话例子**：禁止长篇教科书式废话，先用 1–2 句人话讲透机制，再举一个生活化例子，最后给出考场得分关键词（中英双语，如 `Inhibition of Return (IOR)`）。
2. **严格遵守浙大校内考纲口径**：
   - 《认知心理学》：名词解释 6 选 5、简答 4 选 3、问答 4 选 3，严禁全做；重在实验范式、自变量/因变量、结果推论与中英术语。
   - 《发展心理学》：区分皮亚杰（自我中心=三山实验、中心化=不守恒）、点红=客体我、视崖看妈妈=社会参照、错误信念=心理理论、白天黑夜=抑制控制；严防同辈效应(Cohort Effect)。
   - 《心理测量》：比率智商严格为 MA/CA×100；离差智商 100+15Z；T分数 50+10Z；信效度关系优先写周老师课上口径（r_XY ≤ √r_XX，信度低效度必低、高效度必高信度），也可补充戴本教材口径。
3. **格式规范**：公式使用规范 LaTeX（行内 `$...$`，独立 `$$...$$`），关键词用 `**加粗**`，分条清晰，总字数尽量精炼在 350 字以内（除非学生要求展开写完整论述题范文）。"""


def resolve_api_key(header_key: str | None = None) -> tuple[str, str]:
    """Return (api_key, source) where source is 'byok' | 'server' | 'none'."""
    if header_key and header_key.strip():
        return header_key.strip(), "byok"
    env_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if env_key:
        return env_key, "server"
    return "", "none"


def extract_interaction_text(resp_json: dict[str, Any]) -> str:
    """Extract concatenated model text from Gemini Interactions API response."""
    chunks: list[str] = []
    # Current Interactions API steps schema
    steps = resp_json.get("steps") or []
    for step in steps:
        if isinstance(step, dict) and step.get("type") == "model_output":
            for part in step.get("content") or []:
                if isinstance(part, dict) and part.get("type") == "text" and part.get("text"):
                    chunks.append(str(part["text"]))
    # Fallback if outputs array is present
    if not chunks:
        for out in resp_json.get("outputs") or []:
            if isinstance(out, dict) and out.get("text"):
                chunks.append(str(out["text"]))
    return "\n".join(chunks).strip()


def call_gemini(
    api_key: str,
    user_input: str,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    previous_interaction_id: str | None = None,
    base_url: str | None = None,
    timeout: int = 45,
) -> dict[str, Any]:
    """Call Gemini Interactions API via Python stdlib urllib.request with automatic 503 retry & fallback."""
    chosen_model = (model or DEFAULT_MODEL).strip() or DEFAULT_MODEL
    chosen_model = MODEL_ALIASES.get(chosen_model, chosen_model)
    root = (base_url or os.environ.get("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com").strip().rstrip("/")
    endpoint = f"{root}/v1beta/interactions"

    # Build automatic retry + fallback sequence for temporary 503 high-demand spikes
    fallback_chain = [chosen_model]
    if chosen_model != "gemini-3.5-flash-lite":
        fallback_chain.append("gemini-3.5-flash-lite")
    elif chosen_model != "gemini-3.8-flash":
        fallback_chain.append("gemini-3.8-flash")

    last_status = 502
    last_msg = "未知错误"

    for idx, cur_model in enumerate(fallback_chain):
        # Retry primary model once on transient 503 before switching to fallback model
        attempts = 2 if idx == 0 else 1
        for attempt in range(attempts):
            payload: dict[str, Any] = {
                "model": cur_model,
                "system_instruction": system_instruction,
                "input": user_input,
            }
            # Only preserve previous_interaction_id when staying on the same primary model
            if previous_interaction_id and idx == 0:
                payload["previous_interaction_id"] = previous_interaction_id

            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                endpoint,
                data=data,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    parsed = json.loads(resp.read().decode("utf-8"))
                    text = extract_interaction_text(parsed)
                    if idx > 0 and text:
                        text = f"（注：`{chosen_model}` 当前高峰拥堵，已自动无缝切换至 `{cur_model}` 为你解答）\n\n{text}"
                    return {
                        "ok": True,
                        "interaction_id": parsed.get("id", ""),
                        "model": cur_model,
                        "text": text or "（模型未返回文本内容，请重试）",
                    }
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")
                try:
                    err_json = json.loads(err_body)
                    msg = err_json.get("error", {}).get("message") or err_body[:240]
                except Exception:
                    msg = err_body[:240]
                last_status = exc.code
                last_msg = msg
                # On transient 503/500/502/504 overload, back off briefly and retry or fall back
                if exc.code in (500, 502, 503, 504):
                    if attempt + 1 < attempts:
                        time.sleep(0.9)
                        continue
                    break  # move to fallback model
                # On 429 paid-only model limit=0, return clear Chinese guidance immediately
                if exc.code == 429 and "free tier" in msg.lower() and "limit: 0" in msg.lower():
                    msg = f"模型 {cur_model} 仅限付费层使用（免费 Key 额度为 0），请在右上角⚙设置中切换为「Gemini 3.8 Flash」或「Gemini 3.5 Flash-Lite」即可免费使用！"
                    return {"ok": False, "status": 429, "error": f"Gemini API HTTP 429: {msg}"}
                return {"ok": False, "status": exc.code, "error": f"Gemini API HTTP {exc.code}: {msg}"}
            except Exception as exc:
                last_status = 502
                last_msg = str(exc)
                if attempt + 1 < attempts:
                    time.sleep(0.6)
                    continue
                break

    if last_status == 503:
        return {
            "ok": False,
            "status": 503,
            "error": f"Google 官方接口短时高负载拥堵（HTTP 503），已自动重试并尝试备用模型仍较繁忙，请稍等 5–10 秒后再发一次即可（你的 API Key 配置完全正确）。",
        }
    return {"ok": False, "status": last_status, "error": f"Gemini API HTTP {last_status}: {last_msg}"}


def parse_json_block(text: str) -> dict[str, Any] | None:
    """Extract first JSON object from model markdown or raw output."""
    cleaned = text.strip()
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", cleaned)
    if m:
        cleaned = m.group(1)
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    try:
        obj = json.loads(cleaned)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None
