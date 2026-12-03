#!/usr/bin/env python3
"""生成 App 启动图（Android 自定义启动图四种密度）。

用 App 图标里的卷轴图形作为徽标，按主题色渲染「徽标 + ListDungeon」。
App 端为 app-vue 自定义启动图，尺寸取自 HBuilderX 启动图配置要求：
hdpi 480x762 / xhdpi 720x1242 / xxhdpi 1080x1882 / xxxhdpi 1440x2560。

普通 png 会被 Android 拉伸（宽高比不同的机型会把徽标拉成椭圆），因此同时输出
.9.png：只在四周留白区域标记可拉伸，徽标和文字保持原比例。manifest 用 .9.png。

用法：
    python tools/build-splash.py            # 当前主题：羊皮卷
    python tools/build-splash.py --theme sky
"""
from __future__ import annotations

import argparse
import os
import sys
import tempfile
from dataclasses import dataclass

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
ICON = os.path.join(APP, 'src', 'static', 'icons', '192x192.png')
FONT_WOFF2 = os.path.join(
    APP, 'src', 'assets', 'fonts', 'FusionPixel-12px-subset.woff2'
)
OUT_ROOT = os.path.join(APP, 'src', 'static', 'splash')

SIZES = [
    ('hdpi', 480, 762),
    ('xhdpi', 720, 1242),
    ('xxhdpi', 1080, 1882),
    ('xxxhdpi', 1440, 2560),
]

APP_NAME = 'ListDungeon'
# Fusion Pixel 是 12px 点阵字体，字号取 12 的整数倍最清晰
BASE_FONT = 12
# .9.png 四周可拉伸留白（占画面比例），中间内容保持原比例
STRETCH_X = 0.28
STRETCH_Y = 0.30


@dataclass(frozen=True)
class Theme:
    name: str
    bg: tuple[int, int, int]
    ink: tuple[int, int, int]
    badge: tuple[int, int, int]
    ring: tuple[int, int, int]


THEMES = {
    'paper': Theme(
        name='paper',
        bg=(245, 240, 230),  # --ld-bg 羊皮卷米白
        ink=(59, 58, 54),  # --ld-ink
        badge=(244, 234, 215),
        ring=(224, 212, 186),
    ),
    'sky': Theme(
        name='sky',
        bg=(245, 248, 247),  # --ld-bg 晴空白
        ink=(18, 20, 46),  # --ld-ink
        badge=(255, 255, 255),
        ring=(214, 217, 240),
    ),
}


def glyph_mask() -> Image.Image:
    """从 App 图标中提取深色卷轴，按亮度换算成抗锯齿蒙版。"""
    icon = Image.open(ICON).convert('RGB')
    width, height = icon.size
    pixels = icon.load()
    mask = Image.new('L', (width, height), 0)
    mask_pixels = mask.load()
    for y in range(height):
        for x in range(width):
            r, g, b = pixels[x, y]
            lum = (r * 299 + g * 587 + b * 114) // 1000
            # 图标底色带轻微暗角（216~246），只在明显偏暗的笔画范围取蒙版
            alpha = (150 - lum) * 255 // (150 - 52)
            if alpha > 0:
                mask_pixels[x, y] = min(255, alpha)
    bbox = mask.getbbox()
    assert bbox is not None
    return mask.crop(bbox)


def pixel_font(size: int) -> ImageFont.FreeTypeFont:
    """把子集 woff2 转成 ttf（Pillow 不支持 woff2），按需缓存。"""
    cached = os.path.join(tempfile.gettempdir(), 'listdungeon-splash-font.ttf')
    if not os.path.exists(cached):
        font = TTFont(FONT_WOFF2)
        font.flavor = None
        font.save(cached)
    return ImageFont.truetype(cached, size)


def font_size_for(width: int) -> int:
    """让文字宽度约占画面宽度 40%，并取 12 的倍数。"""
    target = width * 0.40 / 5.33
    steps = round(target / BASE_FONT)
    return max(BASE_FONT, steps * BASE_FONT)


def render(theme: Theme, width: int, height: int) -> Image.Image:
    image = Image.new('RGB', (width, height), theme.bg)
    draw = ImageDraw.Draw(image)

    badge_size = round(width * 0.185)
    font = pixel_font(font_size_for(width))
    text = APP_NAME
    text_box = font.getbbox(text)
    text_width = text_box[2] - text_box[0]
    text_height = text_box[3] - text_box[1]
    gap = round(width * 0.055)
    block_height = badge_size + gap + text_height
    top = round(height * 0.47 - block_height / 2)
    center_x = width // 2

    ring_width = max(1, round(badge_size * 0.012))
    draw.ellipse(
        (
            center_x - badge_size // 2,
            top,
            center_x + badge_size // 2,
            top + badge_size,
        ),
        fill=theme.badge,
        outline=theme.ring,
        width=ring_width,
    )

    mask = glyph_mask()
    glyph_height = round(badge_size * 0.54)
    glyph_width = round(glyph_height * mask.width / mask.height)
    glyph = mask.resize((glyph_width, glyph_height), Image.LANCZOS)
    tint = Image.new('RGB', glyph.size, theme.ink)
    image.paste(
        tint,
        (center_x - glyph_width // 2, top + (badge_size - glyph_height) // 2),
        glyph,
    )

    draw.text(
        (
            center_x - text_width // 2 - text_box[0],
            top + badge_size + gap - text_box[1],
        ),
        text,
        font=font,
        fill=theme.ink,
    )
    return image


def to_nine_patch(image: Image.Image) -> Image.Image:
    """加 1px 黑边标记：只有四周留白可拉伸，中间内容保持比例。

    右/下两条黑边拉满（DCloud 文档要求），否则部分机型启动图边缘会出现灰块。
    """
    inner_w, inner_h = image.size
    canvas = Image.new('RGBA', (inner_w + 2, inner_h + 2), (0, 0, 0, 0))
    canvas.paste(image.convert('RGBA'), (1, 1))

    draw = ImageDraw.Draw(canvas)
    x_band = max(1, round(inner_w * STRETCH_X))
    y_band = max(1, round(inner_h * STRETCH_Y))
    right = inner_w  # 右边框在 canvas 的 x = inner_w + 1，上边可用到 inner_w

    # 上边：左右两侧留白列可横向拉伸
    draw.line([(1, 0), (x_band, 0)], fill=(0, 0, 0, 255))
    draw.line([(inner_w - x_band + 1, 0), (right, 0)], fill=(0, 0, 0, 255))
    # 左边：上下两侧留白行可纵向拉伸
    draw.line([(0, 1), (0, y_band)], fill=(0, 0, 0, 255))
    draw.line([(0, inner_h - y_band + 1), (0, inner_h)], fill=(0, 0, 0, 255))
    # 下边、右边整条拉满
    draw.line([(0, inner_h + 1), (inner_w + 1, inner_h + 1)], fill=(0, 0, 0, 255))
    draw.line([(inner_w + 1, 0), (inner_w + 1, inner_h + 1)], fill=(0, 0, 0, 255))
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--theme', choices=sorted(THEMES), default='paper')
    args = parser.parse_args()
    theme = THEMES[args.theme]
    out_dir = os.path.join(OUT_ROOT, theme.name)
    os.makedirs(out_dir, exist_ok=True)

    for _, width, height in SIZES:
        plain_path = os.path.join(out_dir, f'{width}x{height}.png')
        render(theme, width, height).save(plain_path, optimize=True)
        nine_path = os.path.join(out_dir, f'{width}x{height}.9.png')
        # .9.png 含 1px 边框，内容按目标尺寸减 2 渲染，最终仍是指定分辨率
        to_nine_patch(render(theme, width - 2, height - 2)).save(
            nine_path, optimize=True
        )
        print(
            f'{os.path.relpath(nine_path, ROOT)}  '
            f'({os.path.getsize(nine_path) // 1024} KB)'
        )
    return 0


if __name__ == '__main__':
    sys.exit(main())
