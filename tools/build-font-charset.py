"""生成内置中文字体的字符集：项目文案 + GB2312 一级常用字。"""

import os

ROOT = os.path.join(os.path.dirname(__file__), "..", "app", "src")
OUT = os.path.join(os.path.dirname(__file__), "font-chars.txt")

chars = set()

for dirpath, _, filenames in os.walk(ROOT):
    if "uni_modules" in dirpath:
        continue
    for name in filenames:
        if not name.endswith((".vue", ".ts", ".json", ".css")):
            continue
        try:
            with open(os.path.join(dirpath, name), encoding="utf-8") as f:
                chars.update(f.read())
        except UnicodeDecodeError:
            pass

# GB2312 一级常用字（3755 个），覆盖用户自己输入的中文
for high in range(0xB0, 0xD8):
    for low in range(0xA1, 0xFF):
        try:
            chars.add(bytes([high, low]).decode("gb2312"))
        except UnicodeDecodeError:
            continue

chars.update("，。！？：；、（）【】《》「」『』“”‘’…—·～￥％＋－×÷＝℃•")

chars = {c for c in chars if c.isprintable() and c not in "\r\n\t"}

with open(OUT, "w", encoding="utf-8", newline="") as f:
    f.write("".join(sorted(chars)))

print(f"chars: {len(chars)} -> {OUT}")
