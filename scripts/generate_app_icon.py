"""Generate crisp multi-resolution Windows .ico and PNG app icon for UniSprint Studio."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "assets"


def build_icon() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Warm Mint-Tint rounded squircle background with deep emerald border
    pad = 24
    radius = 112
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=(234, 246, 239, 255),  # #EAF6EF
        outline=(19, 106, 90, 255),  # #136A5A
        width=22,
    )

    # Geometric U emblem in deep emerald (#136A5A)
    stroke = 44
    left_x = 154
    right_x = size - 154
    top_y = 152
    mid_y = 286
    bot_y = 372

    # Vertical stems (overlap seamlessly into arc)
    draw.line([(left_x, top_y), (left_x, mid_y + 6)], fill=(19, 106, 90, 255), width=stroke)
    draw.line([(right_x, top_y), (right_x, mid_y + 6)], fill=(19, 106, 90, 255), width=stroke)
    # Rounded stem top caps & smooth elbow joints
    r_cap = stroke // 2
    draw.ellipse([left_x - r_cap, top_y - r_cap, left_x + r_cap, top_y + r_cap], fill=(19, 106, 90, 255))
    draw.ellipse([right_x - r_cap, top_y - r_cap, right_x + r_cap, top_y + r_cap], fill=(19, 106, 90, 255))
    draw.ellipse([left_x - r_cap, mid_y - r_cap, left_x + r_cap, mid_y + r_cap], fill=(19, 106, 90, 255))
    draw.ellipse([right_x - r_cap, mid_y - r_cap, right_x + r_cap, mid_y + r_cap], fill=(19, 106, 90, 255))

    # Smooth U bottom arc
    arc_bbox = [left_x - r_cap, mid_y - (right_x - left_x) // 2, right_x + r_cap, bot_y + r_cap]
    draw.arc(arc_bbox, start=0, end=180, fill=(19, 106, 90, 255), width=stroke)

    # Coral spark dot in center top (#F08B7E with warm ring)
    cx, cy, cr = size // 2, 168, 42
    draw.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(240, 139, 126, 255))

    png_path = ASSETS_DIR / "icon_256.png"
    ico_path = ASSETS_DIR / "icon.ico"
    img.resize((256, 256), Image.Resampling.LANCZOS).save(png_path, format="PNG")
    img.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"Generated {ico_path} and {png_path}")


if __name__ == "__main__":
    build_icon()
