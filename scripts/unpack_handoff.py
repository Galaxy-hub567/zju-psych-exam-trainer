"""Unpack Antigravity心理学刷题项目交接包.zip into sources/handoff/, skipping old /PPT/ directories."""
from __future__ import annotations

import zipfile
from pathlib import Path

ZIP_PATH = Path(r"d:\MovedFromC\Documents-Codex\2026-12-07\files-mentioned-by-the-user-2\outputs\Antigravity心理学刷题项目交接包.zip")
DEST_DIR = Path(r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff")


def decode_name(info: zipfile.ZipInfo) -> str:
    name = info.filename
    if not (info.flag_bits & 0x800):
        try:
            name = name.encode("cp437").decode("utf-8")
        except Exception:
            try:
                name = name.encode("cp437").decode("gbk")
            except Exception:
                pass
    return name


def main() -> None:
    if not ZIP_PATH.exists():
        raise FileNotFoundError(f"Missing handoff zip: {ZIP_PATH}")

    DEST_DIR.mkdir(parents=True, exist_ok=True)
    extracted = 0
    skipped_ppt = 0

    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        for info in zf.infolist():
            rel = decode_name(info).replace("\\", "/")
            if info.is_dir() or rel.endswith("/"):
                continue
            # Strictly skip old PPT folders and old slide captures
            if "/PPT/" in rel or rel.startswith("PPT/") or rel.startswith("课件关键页/"):
                skipped_ppt += 1
                continue
            target = (DEST_DIR / rel).resolve()
            if not str(target).startswith(str(DEST_DIR.resolve())):
                raise RuntimeError(f"Unsafe path in zip: {rel}")
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                dst.write(src.read())
            extracted += 1

    print(f"Unpacked {extracted} files to {DEST_DIR} (skipped {skipped_ppt} old PPT/slide files).")


if __name__ == "__main__":
    main()
