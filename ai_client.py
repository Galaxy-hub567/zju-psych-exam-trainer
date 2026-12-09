"""Zero-dependency multi-provider AI client for UniSprint Studio.

Supports three sanctioned providers with zero external Python packages:
1. ``chatgpt_sub`` — Official OpenAI Codex CLI logged in via ChatGPT Plus/Pro OAuth
   (100% subscription quota, zero API key, multi-turn thread resume, read-only sandbox).
2. ``openai_compat`` — Any OpenAI-compatible ``/v1/chat/completions`` endpoint
   (Ollama, LM Studio, or user-operated local/remote gateway).
3. ``gemini`` — Official Google Gemini Interactions API with Windows SChannel ``curl.exe``
   transport (eliminates Clash/OpenSSL 3 EOF resets) and HTTP 503 auto-retry + fallback.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
SUPPORTED_MODELS = [
    {"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash（免费可用 · 默认推荐）"},
    {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite（免费可用 · 极速轻量）"},
    {"id": "gemini-4-carbon", "label": "Gemini 4 Carbon（需付费层 · 最强深度推理）"},
    {"id": "gemini-4-neon", "label": "Gemini 4 Neon（需付费层 · 高效旗舰推理）"},
]

CHATGPT_SUB_MODELS = [
    {"id": "chatgpt-sub-balanced", "label": "GPT-5 订阅 · 标准深度（默认推荐 · 逻辑+图表均衡）"},
    {"id": "chatgpt-sub-deep", "label": "GPT-5 订阅 · 深度思考（难题拆解 / 论述题 / 知识体系）"},
    {"id": "chatgpt-sub-fast", "label": "GPT-5 订阅 · 极速查询（快速释义 / 约 4–6 秒）"},
]

MODEL_ALIASES = {
    "gemini-4-argon": "gemini-4-carbon",
}

INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"

ZJU_TUTOR_SYSTEM = """你是「UniSprint Studio · 大学专业课旗舰 AI 导师（GPT-5 / Gemini 驱动）」，面向正在冲刺闭卷高分（85–95 分）的大学本科生（内置浙大心理学三门核心课：认知心理学 / 发展心理学 / 心理测量，同时完全适配任意专业课）。

你的输出将直接在 **UniSprint 富媒体学习画布** 中实时渲染，支持 **矢量 Mermaid 流程图/脑图、Markdown 对比表格、KaTeX 数学公式、双语术语弹窗与语义高亮卡片**。请充分发挥旗舰模型的结构化思维与教学深度，绝不敷衍、绝不堆砌空话。

【表达与视觉呈现铁律】
1. **严禁使用 ASCII 字符树或纯文本画图**：绝对不要用 `├──`、`└──`、`│` 或 ````text` 代码块画框架图！
2. **用真正的可视化 Mermaid 矢量图呈现结构**：
   - 凡涉及**知识框架图、全章脉络、因果链路、信息加工模型、实验流程、发展阶段或理论演变**，**必须**输出一个高质量 ````mermaid` 代码块（优先使用 `flowchart TD` 或 `flowchart LR`）。
   - Mermaid 语法铁律（确保 100% 渲染成功）：
     * 节点 ID 仅用纯英文字母数字（如 `A1`, `B2`），节点标签一律用双引号包裹：`A1["核心概念 (English)"]`；
     * 禁止在标签内使用 HTML 标签（如 `<br/>`）或未转义双引号，换行可拆成子节点或用 `·` 分隔；
     * 善用 `subgraph` 分层分组，每张图保持 8–18 个高信息密度节点，层次清晰、一眼看懂逻辑因果。
3. **用 Markdown 表格做一切对比与矩阵**：
   - 凡涉及 2 个及以上概念辨析、理论流派对比、实验范式（自变量/因变量/核心推论）、易混术语或公式对比，**必须**使用标准 Markdown 表格（`| 维度 | ... |`）。
4. **用语义引用块突出考场高价值信息**：
   - `> 💡 **一句话直觉**：...`（先给生活化顿悟类比）
   - `> ⚠️ **考场高频陷阱**：...`（点破最容易张冠李戴的失分点）
   - `> 🎯 **考场得分模板**：...`（可直接默写上卷的规范踩分句）
5. **深度自适应 + 严格锚定本校考纲与当前章节资料**：
   - 简单追问给精炼直觉；当学生要求「知识框架图 / 实验范式图解 / 对比表 / 大题模板 / 深度讲透」时，**不限制字数**，给足旗舰级的体系深度、实验逻辑（自变量 IV → 任务 → 因变量 DV → 推论）与中英双语关键词（如 `Inhibition of Return (IOR)`）。
   - 优先消化【学生当前章节知识档案】里的本校微课、易混对、双语词与历年真题；若为浙大心理学课程，严格遵守校内口径（认知 6选5/4选3 严禁全做；发展区分三山=自我中心、不守恒=中心化、点红=客体我、视崖=社会参照、错误信念=心理理论、白天黑夜=抑制控制、严防同辈效应；心理测量比率智商 $IQ = \\frac{MA}{CA}\\times 100$、离差智商 $100+15Z$、T分数 $50+10Z$、信效度 $r_{XY} \\le \\sqrt{r_{XX}}$）。
   - 公式一律使用规范 KaTeX（行内 `$...$`，独立公式块 `$$...$$`）；若任务要求仅返回严格 JSON（如批改/出题/建课），则严格仅输出 JSON。"""

_CODEX_STATUS_CACHE: dict[str, Any] = {"ts": 0.0, "data": None}


def resolve_api_key(header_key: str | None = None) -> tuple[str, str]:
    """Return (api_key, source) where source is 'byok' | 'server' | 'none'."""
    if header_key and header_key.strip():
        return header_key.strip(), "byok"
    env_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if env_key:
        return env_key, "server"
    return "", "none"


def _augmented_env() -> dict[str, str]:
    """Ensure standard Node / npm / user-local paths exist even inside frozen PyInstaller GUI apps."""
    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    if sys.platform == "win32":
        cur_path = env.get("PATH") or env.get("Path") or ""
        extras = [
            str(Path.home() / "AppData" / "Roaming" / "npm"),
            r"C:\Program Files\nodejs",
            r"D:\Program Files\nodejs",
            str(Path.home() / ".local" / "bin"),
        ]
        parts = [p for p in cur_path.split(";") if p]
        lower_set = {p.lower() for p in parts}
        for ex in extras:
            if os.path.isdir(ex) and ex.lower() not in lower_set:
                parts.append(ex)
                lower_set.add(ex.lower())
        env["PATH"] = ";".join(parts)
    return env


def _find_codex_bin() -> str | None:
    """Locate official OpenAI Codex CLI executable (avoiding PowerShell .ps1 shim on Windows)."""
    if sys.platform == "win32":
        for name in ("codex.cmd", "codex.exe"):
            hit = shutil.which(name)
            if hit:
                return hit
        candidates = [
            Path.home() / "AppData" / "Roaming" / "npm" / "codex.cmd",
            Path(os.environ.get("APPDATA", "")) / "npm" / "codex.cmd",
            Path.home() / ".local" / "bin" / "codex.exe",
        ]
        for c in candidates:
            if c.is_file():
                return str(c)
        hit = shutil.which("codex")
        if hit and not hit.lower().endswith(".ps1"):
            return hit
        return None
    return shutil.which("codex")


def get_chatgpt_sub_status(force_refresh: bool = False) -> dict[str, Any]:
    """Check whether official OpenAI Codex CLI is installed and logged in via ChatGPT subscription."""
    now = time.time()
    cached = _CODEX_STATUS_CACHE.get("data")
    if not force_refresh and cached is not None and (now - float(_CODEX_STATUS_CACHE.get("ts", 0.0))) < 45.0:
        return dict(cached)

    codex_bin = _find_codex_bin()
    if not codex_bin:
        res = {
            "installed": False,
            "logged_in": False,
            "mode": "none",
            "detail": "本机未检测到官方 Codex CLI（可安装 @openai/codex 后执行 codex login 登录 ChatGPT 订阅，或点「在 ChatGPT 订阅窗口打开」）",
            "binary": "",
        }
        _CODEX_STATUS_CACHE["ts"] = now
        _CODEX_STATUS_CACHE["data"] = res
        return dict(res)

    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.run(
            [codex_bin, "login", "status"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=6,
            env=_augmented_env(),
            creationflags=creationflags,
        )
        combined = f"{proc.stdout or ''} {proc.stderr or ''}".strip()
        low = combined.lower()
        is_logged = proc.returncode == 0 and ("logged in" in low)
        is_chatgpt = is_logged and ("chatgpt" in low)
        mode = "chatgpt" if is_chatgpt else ("api" if is_logged else "none")
        res = {
            "installed": True,
            "logged_in": is_chatgpt,
            "mode": mode,
            "detail": combined or ("已登录 ChatGPT 订阅额度" if is_chatgpt else "未登录 ChatGPT 订阅"),
            "binary": codex_bin,
        }
    except Exception as exc:
        res = {
            "installed": True,
            "logged_in": False,
            "mode": "none",
            "detail": f"检测 Codex 登录状态失败：{exc}",
            "binary": codex_bin,
        }

    _CODEX_STATUS_CACHE["ts"] = now
    _CODEX_STATUS_CACHE["data"] = res
    return dict(res)


def extract_interaction_text(resp_json: dict[str, Any]) -> str:
    """Extract concatenated model text from Gemini Interactions API response."""
    chunks: list[str] = []
    steps = resp_json.get("steps") or []
    for step in steps:
        if isinstance(step, dict) and step.get("type") == "model_output":
            for part in step.get("content") or []:
                if isinstance(part, dict) and part.get("type") == "text" and part.get("text"):
                    chunks.append(str(part["text"]))
    if not chunks:
        for out in resp_json.get("outputs") or []:
            if isinstance(out, dict) and out.get("text"):
                chunks.append(str(out["text"]))
    return "\n".join(chunks).strip()


def _urllib_post_json(endpoint: str, data: bytes, headers: dict[str, str], timeout: int) -> tuple[int, str]:
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_IGNORE_UNEXPECTED_EOF", 0)
    req = urllib.request.Request(endpoint, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            return int(resp.status), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        return int(exc.code), exc.read().decode("utf-8", errors="replace")


def _post_json_raw(
    endpoint: str,
    data: bytes,
    headers: dict[str, str],
    timeout: int,
    max_transport_retries: int = 3,
) -> tuple[int, str]:
    """POST JSON with Windows native curl.exe (SChannel + --http1.1 + --ssl-no-revoke) and transport retries.

    Never exposes auth headers in command-line arguments: uses an ephemeral ``-K`` config file.
    """
    curl_exe = None
    if sys.platform == "win32":
        curl_exe = shutil.which("curl.exe") or (
            r"C:\Windows\System32\curl.exe" if os.path.exists(r"C:\Windows\System32\curl.exe") else None
        )

    last_err: Exception | None = None
    attempts = max(1, int(max_transport_retries))

    for attempt in range(attempts):
        if curl_exe:
            try:
                proxies = urllib.request.getproxies()
                proxy = proxies.get("https") or proxies.get("http") or ""
                with tempfile.TemporaryDirectory() as td:
                    td_p = Path(td)
                    body_f = td_p / "req.json"
                    resp_f = td_p / "resp.json"
                    cfg_f = td_p / "curl.cfg"
                    body_f.write_bytes(data)

                    cfg_lines = ['noproxy = "127.0.0.1,localhost"']
                    for hk, hv in headers.items():
                        safe_k = str(hk).replace('"', "").replace("\r", "").replace("\n", "")
                        safe_v = str(hv).replace('"', "").replace("\r", "").replace("\n", "")
                        cfg_lines.append(f'header = "{safe_k}: {safe_v}"')
                    if proxy and not endpoint.startswith(("http://127.0.0.1", "http://localhost")):
                        safe_proxy = proxy.replace('"', "").replace("\r", "").replace("\n", "")
                        cfg_lines.append(f'proxy = "{safe_proxy}"')
                    cfg_f.write_text("\n".join(cfg_lines) + "\n", encoding="utf-8")

                    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                    cmd = [
                        curl_exe,
                        "-sS",
                        "--http1.1",
                        "--ssl-no-revoke",
                        "-K", str(cfg_f),
                        "-X", "POST",
                        "--max-time", str(timeout),
                        "--connect-timeout", "12",
                        "--data-binary", f"@{body_f}",
                        "-o", str(resp_f),
                        "-w", "%{http_code}",
                        endpoint,
                    ]
                    proc = subprocess.run(cmd, capture_output=True, text=True, creationflags=creationflags)
                    if proc.returncode == 0 and proc.stdout.strip().isdigit():
                        code = int(proc.stdout.strip())
                        body_text = resp_f.read_text(encoding="utf-8", errors="replace") if resp_f.exists() else ""
                        return code, body_text
                    err_txt = (proc.stderr or "").strip() or f"curl exit {proc.returncode}"
                    last_err = RuntimeError(err_txt)
            except Exception as exc:
                last_err = exc

            # On final retry, also try urllib as belt-and-suspenders fallback
            if attempt + 1 >= attempts:
                try:
                    return _urllib_post_json(endpoint, data, headers, timeout)
                except Exception:
                    raise last_err
            time.sleep(0.45 * (attempt + 1))
        else:
            try:
                return _urllib_post_json(endpoint, data, headers, timeout)
            except Exception as exc:
                last_err = exc
                if attempt + 1 >= attempts:
                    raise
                time.sleep(0.45 * (attempt + 1))

    raise last_err or RuntimeError("网络请求失败")


def call_chatgpt_sub(
    user_input: str,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    previous_interaction_id: str | None = None,
    timeout: int = 90,
    allow_resume: bool = True,
) -> dict[str, Any]:
    """Call ChatGPT Plus/Pro subscription directly through official OpenAI Codex CLI (OAuth, zero API cost)."""
    status = get_chatgpt_sub_status()
    if not status.get("installed"):
        return {
            "ok": False,
            "status": 400,
            "error": "本机未检测到官方 Codex CLI。可安装 `@openai/codex` 后执行 `codex login` 登录 ChatGPT 订阅，或点击下方「在 ChatGPT 订阅窗口打开」。",
        }
    if not status.get("logged_in"):
        return {
            "ok": False,
            "status": 401,
            "error": f"Codex CLI 当前未登录 ChatGPT 订阅（状态：{status.get('detail', '未登录')}）。请在终端运行 `codex login` 用你的 ChatGPT 账号登录后重试。",
        }

    codex_bin = str(status["binary"])
    chosen = (model or "chatgpt-sub-balanced").strip() or "chatgpt-sub-balanced"
    effort_map = {
        "chatgpt-sub-fast": "low",
        "chatgpt-sub-balanced": "medium",
        "chatgpt-sub-deep": "high",
    }
    effort = effort_map.get(chosen, "medium")
    custom_model_flag: list[str] = []
    if not chosen.startswith(("chatgpt-sub", "gemini-")):
        custom_model_flag = ["-m", chosen]

    resume_tid = ""
    if allow_resume and previous_interaction_id and previous_interaction_id.startswith("codex:"):
        resume_tid = previous_interaction_id.split(":", 1)[1].strip()

    no_tools_guard = (
        "【运行规则】你是纯问答、可视化教学与出题/批改导师，严禁调用任何终端命令、文件读写或外部工具，直接输出最终高质量中文回答。"
    )

    def _run_once(use_resume_tid: str) -> tuple[bool, dict[str, Any]]:
        t0 = time.time()
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            out_f = td_p / "last_message.txt"
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            if use_resume_tid:
                cmd = [
                    codex_bin,
                    "exec",
                    "resume",
                    "--ignore-user-config",
                    "--ignore-rules",
                    "--skip-git-repo-check",
                    "-c", f'model_reasoning_effort="{effort}"',
                    *custom_model_flag,
                    "--json",
                    "-o", str(out_f),
                    use_resume_tid,
                    "-",
                ]
                prompt_text = f"{no_tools_guard}\n\n{user_input}"
            else:
                cmd = [
                    codex_bin,
                    "exec",
                    "--ignore-user-config",
                    "--ignore-rules",
                    "--skip-git-repo-check",
                    "--sandbox", "read-only",
                    *([] if allow_resume else ["--ephemeral"]),
                    "-C", str(td_p),
                    "-c", f'model_reasoning_effort="{effort}"',
                    *custom_model_flag,
                    "--json",
                    "-o", str(out_f),
                    "-",
                ]
                prompt_text = f"{no_tools_guard}\n\n【系统指令】\n{system_instruction}\n\n{user_input}"

            try:
                proc = subprocess.run(
                    cmd,
                    input=prompt_text,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=timeout,
                    env=_augmented_env(),
                    creationflags=creationflags,
                )
            except subprocess.TimeoutExpired:
                return False, {
                    "ok": False,
                    "status": 504,
                    "error": f"ChatGPT 订阅响应超时（>{timeout} 秒），请检查代理节点或切换为「标准深度 / 极速模式」重试。",
                }
            except Exception as exc:
                return False, {"ok": False, "status": 502, "error": f"启动本地 Codex CLI 失败：{exc}"}

            thread_id = use_resume_tid
            agent_msgs: list[str] = []
            reasoning_parts: list[str] = []
            last_err_msg = ""
            for raw_ln in (proc.stdout or "").splitlines():
                ln = raw_ln.strip()
                if not ln.startswith("{"):
                    continue
                try:
                    ev = json.loads(ln)
                except Exception:
                    continue
                etype = ev.get("type")
                if etype == "thread.started" and ev.get("thread_id"):
                    thread_id = str(ev["thread_id"])
                elif etype == "item.completed":
                    item = ev.get("item") or {}
                    itype = item.get("type")
                    if itype == "agent_message" and item.get("text"):
                        agent_msgs.append(str(item["text"]))
                    elif itype == "reasoning" and item.get("text"):
                        reasoning_parts.append(str(item["text"]))
                elif etype in ("error", "turn.failed"):
                    err_obj = ev.get("error")
                    msg_val = err_obj.get("message") if isinstance(err_obj, dict) else ev.get("message")
                    if msg_val:
                        last_err_msg = str(msg_val)

            answer = ""
            if out_f.exists():
                answer = out_f.read_text(encoding="utf-8", errors="replace").strip()
            if not answer and agent_msgs:
                answer = "\n\n".join(agent_msgs).strip()

            if proc.returncode == 0 and answer:
                return True, {
                    "ok": True,
                    "interaction_id": f"codex:{thread_id}" if (allow_resume and thread_id) else "",
                    "model": chosen,
                    "provider": "chatgpt_sub",
                    "reasoning": "\n".join(reasoning_parts).strip(),
                    "elapsed_sec": round(time.time() - t0, 2),
                    "text": answer,
                }

            # Try to unpack nested JSON error message if Codex returned API JSON string
            clean_err = last_err_msg or (proc.stderr or "").strip()[:260] or f"codex exit {proc.returncode}"
            try:
                nested = json.loads(clean_err)
                if isinstance(nested, dict):
                    clean_err = (nested.get("error") or {}).get("message") or nested.get("detail") or clean_err
            except Exception:
                pass
            low = clean_err.lower()
            if "usage limit" in low or "rate limit" in low or "quota" in low:
                clean_err = f"ChatGPT 订阅当前时段额度已达上限：{clean_err}"
            elif "unauthorized" in low or "login" in low or "auth" in low:
                _CODEX_STATUS_CACHE["ts"] = 0.0
                clean_err = f"ChatGPT 订阅登录态已过期，请在终端重新执行 `codex login`：{clean_err}"
            return False, {"ok": False, "status": 502, "error": f"ChatGPT 订阅调用失败：{clean_err}"}

    ok, res = _run_once(resume_tid)
    if not ok and resume_tid:
        # Transparently retry as fresh session if previous thread ID expired
        ok, res = _run_once("")
    return res


def stream_chatgpt_sub(
    user_input: str,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    previous_interaction_id: str | None = None,
    timeout: int = 120,
):
    """Yield live progress & reasoning events while running Codex CLI on ChatGPT subscription."""
    status = get_chatgpt_sub_status()
    if not status.get("installed"):
        yield {"type": "error", "error": "本机未检测到官方 Codex CLI，请先安装并执行 `codex login` 登录 ChatGPT 订阅。"}
        return
    if not status.get("logged_in"):
        yield {"type": "error", "error": f"Codex CLI 当前未登录 ChatGPT 订阅（状态：{status.get('detail', '未登录')}）。"}
        return

    codex_bin = str(status["binary"])
    chosen = (model or "chatgpt-sub-balanced").strip() or "chatgpt-sub-balanced"
    effort_map = {"chatgpt-sub-fast": "low", "chatgpt-sub-balanced": "medium", "chatgpt-sub-deep": "high"}
    effort = effort_map.get(chosen, "medium")
    effort_zh = {"low": "极速", "medium": "标准深度", "high": "深度思考"}.get(effort, "标准深度")
    custom_model_flag: list[str] = [] if chosen.startswith(("chatgpt-sub", "gemini-")) else ["-m", chosen]

    resume_tid = ""
    if previous_interaction_id and previous_interaction_id.startswith("codex:"):
        resume_tid = previous_interaction_id.split(":", 1)[1].strip()

    no_tools_guard = (
        "【运行规则】你是纯问答、可视化教学与出题/批改导师，严禁调用任何终端命令、文件读写或外部工具，直接输出最终高质量中文回答。"
    )

    yield {"type": "status", "message": f"已接入 ChatGPT 订阅通道（GPT-5 · {effort_zh}）..."}

    def _stream_once(use_resume_tid: str):
        t0 = time.time()
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            out_f = td_p / "last_message.txt"
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            if use_resume_tid:
                cmd = [
                    codex_bin, "exec", "resume",
                    "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
                    "-c", f'model_reasoning_effort="{effort}"',
                    *custom_model_flag,
                    "--json", "-o", str(out_f),
                    use_resume_tid, "-",
                ]
                prompt_text = f"{no_tools_guard}\n\n{user_input}"
            else:
                cmd = [
                    codex_bin, "exec",
                    "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
                    "--sandbox", "read-only",
                    "-C", str(td_p),
                    "-c", f'model_reasoning_effort="{effort}"',
                    *custom_model_flag,
                    "--json", "-o", str(out_f), "-",
                ]
                prompt_text = f"{no_tools_guard}\n\n【系统指令】\n{system_instruction}\n\n{user_input}"

            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=_augmented_env(),
                creationflags=creationflags,
            )
            assert proc.stdin is not None and proc.stdout is not None
            try:
                proc.stdin.write(prompt_text)
                proc.stdin.close()
            except Exception:
                pass

            thread_id = use_resume_tid
            agent_msgs: list[str] = []
            reasoning_parts: list[str] = []
            last_err_msg = ""

            for raw_ln in proc.stdout:
                if time.time() - t0 > timeout:
                    proc.kill()
                    return False, {"type": "error", "error": f"ChatGPT 订阅响应超时（>{timeout} 秒），请重试或切至标准深度。"}
                ln = raw_ln.strip()
                if not ln.startswith("{"):
                    continue
                try:
                    ev = json.loads(ln)
                except Exception:
                    continue
                etype = ev.get("type")
                if etype == "thread.started" and ev.get("thread_id"):
                    thread_id = str(ev["thread_id"])
                    yield {"type": "status", "message": f"GPT-5（{effort_zh}）正在结合当前章节知识档案构思结构与图表..."}
                elif etype == "item.completed":
                    item = ev.get("item") or {}
                    itype = item.get("type")
                    if itype == "reasoning" and item.get("text"):
                        rtxt = str(item["text"])
                        reasoning_parts.append(rtxt)
                        yield {"type": "reasoning", "text": rtxt}
                    elif itype == "agent_message" and item.get("text"):
                        agent_msgs.append(str(item["text"]))
                elif etype in ("error", "turn.failed"):
                    err_obj = ev.get("error")
                    msg_val = err_obj.get("message") if isinstance(err_obj, dict) else ev.get("message")
                    if msg_val:
                        last_err_msg = str(msg_val)

            proc.wait(timeout=5)
            stderr_txt = proc.stderr.read() if proc.stderr else ""
            answer = out_f.read_text(encoding="utf-8", errors="replace").strip() if out_f.exists() else ""
            if not answer and agent_msgs:
                answer = "\n\n".join(agent_msgs).strip()

            if proc.returncode == 0 and answer:
                return True, {
                    "type": "done",
                    "reply": answer,
                    "interaction_id": f"codex:{thread_id}" if thread_id else "",
                    "model": chosen,
                    "provider": "chatgpt_sub",
                    "reasoning": "\n".join(reasoning_parts).strip(),
                    "elapsed_sec": round(time.time() - t0, 2),
                }

            clean_err = last_err_msg or stderr_txt.strip()[:240] or f"codex exit {proc.returncode}"
            try:
                nested = json.loads(clean_err)
                if isinstance(nested, dict):
                    clean_err = (nested.get("error") or {}).get("message") or nested.get("detail") or clean_err
            except Exception:
                pass
            return False, {"type": "error", "error": f"ChatGPT 订阅调用失败：{clean_err}"}

    gen = _stream_once(resume_tid)
    final_ok = False
    final_payload: dict[str, Any] = {}
    try:
        while True:
            ev = next(gen)
            yield ev
    except StopIteration as stop:
        final_ok, final_payload = stop.value

    if not final_ok and resume_tid:
        yield {"type": "status", "message": "旧会话已过期，正在为你开启全新的 GPT-5 对话线程..."}
        gen2 = _stream_once("")
        try:
            while True:
                ev = next(gen2)
                yield ev
        except StopIteration as stop:
            final_ok, final_payload = stop.value

    yield final_payload


def call_openai_compat(
    user_input: str,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    base_url: str | None = None,
    api_key: str = "",
    timeout: int = 60,
) -> dict[str, Any]:
    """Call any OpenAI-compatible ``/v1/chat/completions`` endpoint (Ollama, LM Studio, self-hosted gateway)."""
    root = (base_url or os.environ.get("OPENAI_BASE_URL") or "http://127.0.0.1:11434/v1").strip().rstrip("/")
    if root.endswith("/chat/completions"):
        endpoint = root
    elif root.endswith("/v1"):
        endpoint = f"{root}/chat/completions"
    else:
        endpoint = f"{root}/v1/chat/completions"

    chosen_model = (model or os.environ.get("OPENAI_MODEL") or "gpt-4o-mini").strip()
    if chosen_model.startswith(("gemini-", "chatgpt-sub")):
        chosen_model = "gpt-4o-mini"

    payload = {
        "model": chosen_model,
        "messages": [
            {"role": "system", "content": system_instruction},
            {"role": "user", "content": user_input},
        ],
        "temperature": 0.4,
    }
    headers = {"Content-Type": "application/json"}
    clean_key = (api_key or ("" if base_url else (os.environ.get("OPENAI_API_KEY") or ""))).strip()
    if clean_key:
        headers["Authorization"] = f"Bearer {clean_key}"

    try:
        status, body = _post_json_raw(endpoint, json.dumps(payload, ensure_ascii=False).encode("utf-8"), headers, timeout)
    except Exception as exc:
        return {"ok": False, "status": 502, "error": f"连接 OpenAI 兼容接口（{endpoint}）失败：{exc}"}

    if 200 <= status < 300:
        try:
            parsed = json.loads(body)
            choices = parsed.get("choices") or []
            msg_text = ((choices[0].get("message") or {}).get("content") or "").strip() if choices else ""
        except Exception as exc:
            return {"ok": False, "status": 502, "error": f"接口返回非标准 OpenAI JSON：{exc}"}
        return {
            "ok": True,
            "interaction_id": "",
            "model": parsed.get("model") or chosen_model,
            "provider": "openai_compat",
            "text": msg_text or "（模型未返回文本内容，请重试）",
        }

    try:
        err_j = json.loads(body)
        emsg = (err_j.get("error") or {}).get("message") or body[:240]
    except Exception:
        emsg = body[:240]
    return {"ok": False, "status": status, "error": f"OpenAI 兼容接口 HTTP {status}: {emsg}"}


def call_gemini(
    api_key: str,
    user_input: str,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    previous_interaction_id: str | None = None,
    base_url: str | None = None,
    timeout: int = 45,
) -> dict[str, Any]:
    """Call Gemini Interactions API with Windows SChannel TLS, transport retries, and 503 fallback."""
    chosen_model = (model or DEFAULT_MODEL).strip() or DEFAULT_MODEL
    chosen_model = MODEL_ALIASES.get(chosen_model, chosen_model)
    if chosen_model.startswith("chatgpt-sub"):
        chosen_model = DEFAULT_MODEL
    root = (base_url or os.environ.get("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com").strip().rstrip("/")
    endpoint = f"{root}/v1beta/interactions"

    fallback_chain = [chosen_model]
    if chosen_model != "gemini-3.5-flash-lite":
        fallback_chain.append("gemini-3.5-flash-lite")
    elif chosen_model != "gemini-3.8-flash":
        fallback_chain.append("gemini-3.8-flash")

    last_status = 502
    last_msg = "未知错误"
    gemini_prev_id = (
        previous_interaction_id
        if (previous_interaction_id and not previous_interaction_id.startswith("codex:"))
        else None
    )

    for idx, cur_model in enumerate(fallback_chain):
        attempts = 2 if idx == 0 else 1
        for attempt in range(attempts):
            payload: dict[str, Any] = {
                "model": cur_model,
                "system_instruction": system_instruction,
                "input": user_input,
            }
            if gemini_prev_id and idx == 0:
                payload["previous_interaction_id"] = gemini_prev_id

            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers = {
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            }
            try:
                status, resp_body = _post_json_raw(endpoint, data, headers, timeout)
            except Exception as exc:
                last_status = 502
                raw_err = str(exc)
                if any(k in raw_err.lower() for k in ("schannel", "eof", "ssl", "reset", "timed out", "curl: (35)", "curl: (56)")):
                    last_msg = f"本机代理 TLS 握手被重置（已自动重试 3 次，请切换 Clash 节点或改用「ChatGPT 订阅额度」直连）。详情：{raw_err[:120]}"
                else:
                    last_msg = raw_err
                break

            if 200 <= status < 300:
                try:
                    parsed = json.loads(resp_body)
                except Exception:
                    return {"ok": False, "status": 502, "error": "Gemini 返回了非 JSON 响应（请检查 Base URL 或代理节点）"}
                text = extract_interaction_text(parsed)
                if idx > 0 and text:
                    text = f"（注：`{chosen_model}` 当前高峰拥堵，已自动无缝切换至 `{cur_model}` 为你解答）\n\n{text}"
                return {
                    "ok": True,
                    "interaction_id": parsed.get("id", ""),
                    "model": cur_model,
                    "provider": "gemini",
                    "text": text or "（模型未返回文本内容，请重试）",
                }

            try:
                err_json = json.loads(resp_body)
                msg = err_json.get("error", {}).get("message") or resp_body[:240]
            except Exception:
                msg = resp_body[:240]
            last_status = status
            last_msg = msg

            if status in (500, 502, 503, 504):
                if attempt + 1 < attempts:
                    time.sleep(0.9)
                    continue
                break
            if status == 429 and "free tier" in msg.lower() and "limit: 0" in msg.lower():
                msg = f"模型 {cur_model} 仅限付费层使用（免费 Key 额度为 0），请在右上角⚙设置中切换为「ChatGPT 订阅额度」或「Gemini 3.8 Flash」即可！"
                return {"ok": False, "status": 429, "error": f"Gemini API HTTP 429: {msg}"}
            return {"ok": False, "status": status, "error": f"Gemini API HTTP {status}: {msg}"}

    if last_status == 503:
        return {
            "ok": False,
            "status": 503,
            "error": "Google 官方接口短时高负载拥堵（HTTP 503），已自动重试并尝试备用模型仍较繁忙，可切回「ChatGPT 订阅额度」或稍等几秒再试。",
        }
    return {"ok": False, "status": last_status, "error": f"Gemini API HTTP {last_status}: {last_msg}"}


def resolve_provider(requested_provider: str | None = None) -> str:
    """Resolve effective AI provider: ``chatgpt_sub`` | ``openai_compat`` | ``gemini``."""
    p = (requested_provider or "auto").strip().lower()
    if p in ("chatgpt_sub", "openai_compat", "gemini"):
        return p
    if get_chatgpt_sub_status().get("logged_in"):
        return "chatgpt_sub"
    return "gemini"


def call_ai(
    user_input: str,
    provider: str | None = None,
    api_key: str | None = None,
    system_instruction: str = ZJU_TUTOR_SYSTEM,
    model: str | None = None,
    previous_interaction_id: str | None = None,
    base_url: str | None = None,
    timeout: int = 90,
    allow_resume: bool = True,
) -> dict[str, Any]:
    """Unified multi-provider AI entrypoint (ChatGPT Subscription -> OpenAI-Compat -> Gemini)."""
    eff_provider = resolve_provider(provider)
    if eff_provider == "chatgpt_sub":
        return call_chatgpt_sub(
            user_input=user_input,
            system_instruction=system_instruction,
            model=model,
            previous_interaction_id=previous_interaction_id,
            timeout=timeout,
            allow_resume=allow_resume,
        )
    if eff_provider == "openai_compat":
        return call_openai_compat(
            user_input=user_input,
            system_instruction=system_instruction,
            model=model,
            base_url=base_url,
            api_key=api_key or "",
            timeout=min(timeout, 75),
        )

    resolved_key, _ = resolve_api_key(api_key)
    if not resolved_key:
        return {
            "ok": False,
            "status": 400,
            "error": "当前为 Gemini API 模式且尚未配置 API Key。你可以在右上角 ⚙ 设置中切换为「ChatGPT 订阅额度直连（零 API 费）」，或填入 Gemini API Key。",
        }
    return call_gemini(
        api_key=resolved_key,
        user_input=user_input,
        system_instruction=system_instruction,
        model=model,
        previous_interaction_id=previous_interaction_id,
        base_url=base_url,
        timeout=min(timeout, 45),
    )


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
