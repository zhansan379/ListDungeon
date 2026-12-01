# 纸页主题羊皮纸纹理

素材来自用户提供的无 watermark 版本 `unwatermarked_图片处理需求.png`（1792×2272），已裁剪为两份资源：

| 文件 | 用途 | 说明 |
| --- | --- | --- |
| `app/src/assets/textures/parchment-bg.jpg` | 列表内页背景 | 从原图中央干净区域裁取（430,280–1340,2100），缩放到 580×1200，以 `cover` 铺满，不重复 |
| `app/src/assets/textures/parchment-border-fade.webp` | 九宫格边框 | 原图缩放到 800×1014；外圈 55px 保持实边，向内 45px 用 alpha 渐隐到透明，再以 CSS `border-image` 按 100px 切片、22px 显示。四角固定、四边拉伸，边框内缘直接融进内页 |

同时保留：

- `app/src/assets/textures/compass-rose.svg`：列表底部的罗盘水印。

原来的四张 `parchment-1..4.jpg`、`wax-seal.svg`、带水印的 VCG 版本以及旧的实边 `parchment-border.jpg` 均已删除。

## 为什么内缘要渐隐

只用实边图片做 `border-image` 时，18–22px 的边框和独立的内页背景之间会出现一条硬边，看起来像“内容直接贴在背景上”。现在边框图片本身带 alpha 渐隐，绘制时会自然过渡到内页纹理。

> 若要公开发布，请确认该素材的授权范围；当前仅用于本地原型。
