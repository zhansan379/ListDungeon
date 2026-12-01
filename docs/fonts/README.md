# 内置字体

App 打包时内置三套开源字体，按主题切换：

| 字体 | 文件 | 用途 | 体积 |
| --- | --- | --- | --- |
| Fusion Pixel 12px Proportional（简体中文） | `app/src/assets/fonts/FusionPixel-12px-subset.woff2` | 纸页主题的全局像素字体 | 约 130 KB |
| Inter Variable | `app/src/assets/fonts/Inter-subset.woff2` | 亮蓝 / 霓虹夜：英文、数字、拉丁符号 | 约 104 KB |
| Noto Sans SC Variable | `app/src/assets/fonts/NotoSansSC-subset.woff2` | 亮蓝 / 霓虹夜：中文、中文标点 | 约 1.04 MB |

## 主题规则

- `theme-paper`（纸页）：`Fusion Pixel`，全局 `font-synthesis: none`，避免像素字被合成加粗。
- `theme-adaptly`（亮蓝）与 `theme-neon`（霓虹夜）：恢复 `Inter + Noto Sans SC`，保留原来的字重与排版。
- 字体切换在 `src/styles/theme.css` 里按 `body.theme-*` 覆盖，H5 同时覆盖 `uni-page-body`。

## 子集范围

- Fusion Pixel：项目源码中出现的全部字符 + **GB2312 一级常用字（3755 个）** + 常用中文标点，共 3908 字。
- Inter：`U+0020-007E`、`U+00A0-00FF`、常用标点与箭头符号。
- Noto Sans SC：项目源码中出现的全部字符 + GB2312 一级常用字 + 常用中文标点，共 3908 字。
- 用户输入的生僻字回退系统字体（苹方 / 雅黑 / Noto Sans CJK）。

## 重新生成子集

```bash
# 字符集：扫描 app/src 并加入 GB2312 一级字
python tools/build-font-charset.py

# 需要 fonttools + brotli
pyftsubset fusion-pixel-12px-proportional-zh_hans.ttf \
  --text-file=tools/font-chars.txt \
  --flavor=woff2 --layout-features="*" --no-hinting \
  --output-file=app/src/assets/fonts/FusionPixel-12px-subset.woff2

pyftsubset InterVariable.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030-205E,U+2190-21FF,U+2200-22FF,U+20AC" \
  --flavor=woff2 --layout-features="*" \
  --output-file=app/src/assets/fonts/Inter-subset.woff2

pyftsubset NotoSansSC-VF.ttf \
  --text-file=tools/font-chars.txt \
  --flavor=woff2 --layout-features="*" \
  --output-file=app/src/assets/fonts/NotoSansSC-subset.woff2
```

源字体下载地址：

- Fusion Pixel Font（当前 `2026.11.10`，12px Proportional / zh_hans）：<https://github.com/TakWolf/fusion-pixel-font>
- Inter: <https://github.com/rsms/inter>
- Noto Sans SC: <https://github.com/notofonts/noto-cjk>

## 授权

三套字体均为 SIL Open Font License 1.1：

- `OFL-FusionPixel.txt`
- `OFL-Inter.txt`
- `OFL-NotoSansSC.txt`

Fusion Pixel 的组成字体许可证见 `FusionPixel-LICENSES/`。
