#!/usr/bin/env python3
"""UniSprint Studio — Native Windows Desktop Application (Edge WebView2 + Local SQLite).

Runs the full UniSprint Studio backend + React frontend inside a dedicated native
Windows window with zero browser chrome, persistent local UserData storage,
instant offline startup, and native PDF / PPTX / DOCX course ingestion.
"""
from __future__ import annotations

import ctypes
import json
import os
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path


def _prepare_desktop_env() -> Path:
    os.environ["UNISPRINT_DESKTOP"] = "1"
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        data_dir = Path(os.environ.get("UNISPRINT_DATA_DIR") or str(exe_dir / "UserData"))
    else:
        proj_dir = Path(__file__).resolve().parent
        data_dir = Path(os.environ.get("UNISPRINT_DATA_DIR") or str(proj_dir / "UserData"))
    data_dir.mkdir(parents=True, exist_ok=True)
    os.environ["UNISPRINT_DATA_DIR"] = str(data_dir)
    os.environ["PSYCH_DB"] = str(data_dir / "trainer.db")
    return data_dir


def _set_windows_app_id() -> None:
    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("UniSprint.Studio.Desktop.2")
        except Exception:
            pass


def _wait_for_health(url: str, timeout_sec: float = 10.0) -> bool:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.08)
    return False


class DesktopBridge:
    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._chatgpt_window = None

    def open_data_folder(self) -> dict:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        if hasattr(os, "startfile"):
            os.startfile(str(self._data_dir))  # type: ignore[attr-defined]
        return {"ok": True, "path": str(self._data_dir)}

    def open_chatgpt_window(self, prompt: str = "") -> dict:
        """Open (or navigate) a docked native WebView2 companion window to official ChatGPT web chat."""
        import webview

        clean = (prompt or "").strip()[:3600]
        url = (
            f"https://chatgpt.com/?q={urllib.parse.quote(clean, safe='')}"
            if clean
            else "https://chatgpt.com/"
        )
        win = self._chatgpt_window
        if win is not None and win in webview.windows:
            try:
                win.load_url(url)
                win.show()
                return {"ok": True, "reused": True, "url": url}
            except Exception:
                self._chatgpt_window = None

        self._chatgpt_window = webview.create_window(
            title="ChatGPT 订阅伴随窗 · UniSprint Studio",
            url=url,
            width=540,
            height=840,
            min_size=(400, 560),
            resizable=True,
            text_select=True,
        )
        return {"ok": True, "reused": False, "url": url}

    def get_app_info(self) -> dict:
        return {"app": "UniSprint Studio", "version": "2.1.0", "data_dir": str(self._data_dir)}


def main() -> None:
    _set_windows_app_id()
    data_dir = _prepare_desktop_env()

    # Import app AFTER desktop env vars are set so USER_DATA_DIR / DEFAULT_DB resolve cleanly
    import app as backend

    srv = backend.create_server("127.0.0.1", 0, data_dir / "trainer.db")
    port = srv.server_address[1]
    base_url = f"http://127.0.0.1:{port}"

    server_thread = threading.Thread(target=srv.serve_forever, daemon=True, name="UniSprintBackend")
    server_thread.start()

    if not _wait_for_health(f"{base_url}/api/health", timeout_sec=12.0):
        srv.shutdown()
        srv.server_close()
        raise RuntimeError("UniSprint Studio 本地后端启动超时")

    # Headless verification mode for automated build smoke tests
    if "--smoke-test" in sys.argv:
        with urllib.request.urlopen(f"{base_url}/api/runtime", timeout=3.0) as r1:
            rt = r1.read().decode("utf-8")
        with urllib.request.urlopen(f"{base_url}/api/health", timeout=3.0) as r2:
            hl = r2.read().decode("utf-8")
        with urllib.request.urlopen(f"{base_url}/", timeout=3.0) as r3:
            html_len = len(r3.read())
        print(f"SMOKE_OK port={port} html_bytes={html_len} health={hl} runtime={rt}", flush=True)
        srv.shutdown()
        srv.server_close()
        return

    import webview

    profile_dir = data_dir / "webview_profile"
    profile_dir.mkdir(parents=True, exist_ok=True)

    icon_path = backend.BASE_DIR / "assets" / "icon.ico"
    bridge = DesktopBridge(data_dir)
    log_file = data_dir / "desktop.log"
    win_state_file = data_dir / "window_state.json"
    gui_verify = "--gui-verify" in sys.argv

    # Restore saved window bounds safely clamped to primary monitor bounds
    win_w, win_h = 1380, 860
    win_x: int | None = None
    win_y: int | None = None
    if not gui_verify and win_state_file.exists():
        try:
            st = json.loads(win_state_file.read_text(encoding="utf-8"))
            win_w = max(960, min(2560, int(st.get("width", 1380))))
            win_h = max(640, min(1440, int(st.get("height", 860))))
            sx, sy = int(st.get("x", -1)), int(st.get("y", -1))
            if 0 <= sx <= 2200 and 0 <= sy <= 1200:
                win_x, win_y = sx, sy
        except Exception:
            pass

    window = webview.create_window(
        title="UniSprint Studio · 大学专业课速通工作台",
        url=base_url,
        width=win_w,
        height=win_h,
        x=win_x,
        y=win_y,
        min_size=(960, 640),
        resizable=True,
        background_color="#F5F3EE",
        text_select=True,
        js_api=bridge,
    )

    def _save_window_state() -> None:
        if gui_verify:
            return
        try:
            payload = {
                "width": int(window.width or 1380),
                "height": int(window.height or 860),
                "x": int(window.x or 0),
                "y": int(window.y or 0),
            }
            win_state_file.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass

    try:
        window.events.closing += _save_window_state
    except Exception:
        pass

    def _on_verify() -> None:
        # Wait for WebView2 DOM + React hydration to settle, then evaluate live DOM
        time.sleep(3.2)
        try:
            title = window.evaluate_js("document.title")
            body_has_studio = window.evaluate_js(
                "document.body && document.body.innerText.includes('今天') && document.body.innerText.includes('学习') && document.body.innerText.includes('练习') && document.body.innerText.includes('考试')"
            )
            rt_json = window.evaluate_js(
                "(() => { const x = new XMLHttpRequest(); x.open('GET', '/api/runtime', false); x.send(); return x.responseText; })()"
            )
            (data_dir / "gui_verify.txt").write_text(
                f"OK\ntitle={title}\nhas_studio={body_has_studio}\nruntime={rt_json}\n",
                encoding="utf-8",
            )
        except Exception as exc:
            (data_dir / "gui_verify.txt").write_text(f"ERR: {exc}\n", encoding="utf-8")
        finally:
            window.destroy()

    try:
        webview.start(
            func=_on_verify if gui_verify else None,
            gui="edgechromium",
            storage_path=str(profile_dir),
            private_mode=False,
            icon=str(icon_path) if icon_path.exists() else None,
            debug=("--devtools" in sys.argv),
        )
    except Exception as exc:
        import traceback
        log_file.write_text(traceback.format_exc(), encoding="utf-8")
        raise
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
