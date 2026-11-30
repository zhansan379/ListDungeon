# 内置字体

App 打包时内置两套开源字体，保证 iOS / Android / H5 的字形和字重一致，不依赖系统字体：

| 字体 | 文件 | 用途 | 体积 |
| --- | --- | --- | --- |
| Inter Variable | `app/src/static/fonts/Inter-subset.woff2` | 英文、数字、拉丁符号 | 约 104 KB |
| Noto Sans SC Variable | `app/src/static/fonts/NotoSansSC-subset.woff2` | 中文、中文标点 | 约 1.04 MB |

## 子集范围

- Inter：`U+0020-007E`、`U+00A0-00FF`、常用标点与箭头符号。
- Noto Sans SC：项目源码中出现的全部字符 + **GB2312 一级常用字（3755 个）** + 常用中文标点，共 3898 字。
- 两套字体都保留 `wght 100–900` 可变字重，CSS 里可继续使用 400 / 500 / 600 / 700。
- 用户输入的生僻字（GB2312 一级之外）回退到系统字体（苹方 / Noto Sans / 雅黑），不影响使用。

## 重新生成子集

```bash
# 字符集
python tools/build-font-charset.py

# 需要 fonttools + brotli
pyftsubset InterVariable.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030-205E,U+2190-21FF,U+2200-22FF,U+20AC" \
  --flavor=woff2 --layout-features="*" --output-file=Inter-subset.woff2

pyftsubset NotoSansSC-VF.ttf \
  --text-file=chars.txt \
  --flavor=woff2 --layout-features="*" --output-file=NotoSansSC-subset.woff2
```

源字体下载地址：

- Inter: <https://github.com/rsms/inter>
- Noto Sans SC: <https://github.com/notofonts/noto-cjk>

## 授权

两套字体均为 SIL Open Font License 1.1，许可证全文见同目录 `OFL-Inter.txt` 与 `OFL-NotoSansSC.txt`。
