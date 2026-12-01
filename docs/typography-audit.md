# 字体与顶部栏规范审计

审计日期：2026-12-01
范围：`app/src` 下全部 `.vue` / `.css`

## 1. 现状

- 共 **279 处** `font-size` 声明，分布在 **28 个文件**。
- 共出现 **23 种**字号（全部是 px，没有 rpx）。
- 没有任何字体令牌，全部是字面量。

| 字号 | 次数 | 典型用途 |
| --- | --- | --- |
| 9px | 7 | `.due`、`.pick-label`、`.deck-lv`、`.rating-xp` |
| 9.5px | 7 | `.char-count`、`.catalog-meta`、`.deck-num` |
| 10px | 44 | chip、徽标、计数、`.section-hint` |
| 10.5px | 8 | `.head-btn`、`.chapter-chip`、`.card-back` |
| 11px | 44 | `.task-note`、`.as-desc`（部分）、`.ld-eyebrow` |
| 11.5px | 1 | `.due b` |
| 12px | 43 | `.back`、`.quest-nav-level`、`.field-label` |
| 12.5px | 5 | `.pick-chapter-name`、`.quota-modal-text` |
| 13px | 25 | `.ld-sub`、`.ld-row-text`、`.form-textarea` |
| 13.5px | 1 | `.chapter-name` |
| 14px | 28 | `.task-title`、`.pixel-btn`、`.as-title`、`.as-cancel` |
| 14.5px | 1 | `.deck-name`（技能首页） |
| 15px | 18 | `.section-title`、`.nav-title`、`.md-body` |
| 16px | 13 | `.editor-title`、`.builtin-title`、`.title`（PixelModal） |
| 17px | 6 | `.head-title`、`.quest-nav-title` |
| 18px | 9 | 顶部栏图标、`.nav-dots`、`.new-btn` |
| 19px | 1 | `.quest-add-icon` |
| 20px | 5 | `.as-icon`、`.close`、`.bar-btn`（图片查看器） |
| 22px | 6 | 返回箭头、`.stat-num`、`.hud-level`、`.card-front` |
| 24px | 1 | `.hud-level`（成长页） |
| 26px | 1 | `.levelup-title` |
| 28px | 2 | `.ld-title`、`.summary-title` |
| 30px | 3 | `.hero-title`、`.train-big`、图片查看器左右箭头 |

半像素字号（9.5 / 10.5 / 11.5 / 12.5 / 13.5 / 14.5）共 23 处，属于逐像素微调留下的漂移。

## 2. 主要问题（均已在本次改造中处理）

1. **同一角色多套尺寸**：顶部栏标题 15/16/17px 三种，右侧动作 12/14/15px 三种，返回 12px 文字 / 22px 图标 / 14px 文字三种。
2. **ActionSheet 被下游页面覆盖**：`pages/skill/card-edit.vue:656-662` 把行高改成 56px、行标题改成 16px，理由是「字号比默认列表大一点」，导致同一个组件两种外观。
3. **ActionSheet 样式由数据推断**：`iconMode = items.some(item => item.icon)`。任何菜单只要加一个图标，整张面板就从「列表样式（带取消行）」翻成「图标样式（无取消行）」，属于隐性耦合。
4. **图标来源不统一**：同一产品里并存 CSS 绘制（`.search-glass`）、SVG mask（card-edit 工具条）、字符字形（`✎ ＋ ⌫ ≡ → ⌕ ★`）、背景图（TabBar）。
5. **返回符号不统一**：`‹ 返回`、`← 卡片预览`、`‹`、`取消/退出` 四种写法混用。

## 3. 字号阶梯

23 种收敛为 **12 个实际字号**。除标注外，均使用 `--ld-fs-*` 令牌，不再写字面量。

| 令牌 | 值 | 语义 | 合并来源 |
| --- | --- | --- | --- |
| `--ld-fs-display` | 30px | 头图大标题、超大数字 | 30 |
| `--ld-fs-page-title` | 28px | 页面大标题、结算标题 | 28、26 |
| `--ld-fs-number` | 22px | 统计数字、等级、卡面 | 22、24 |
| `--ld-fs-bar-title` | 16px | 顶部栏标题、弹窗标题 | 16、17 |
| `--ld-fs-section` | 15px | 分区标题、面板标题、大号正文 | 15、14.5 |
| `--ld-fs-body` | 14px | 列表行、按钮、输入框、面板行 | 14、13.5 |
| `--ld-fs-body-sm` | 13px | 次要正文、富文本、textarea | 13、12.5 |
| `--ld-fs-caption` | 12px | 返回文字、字段标签、meta | 12、11.5 |
| `--ld-fs-note` | 11px | 说明、注释、分组计数 | 11、10.5 |
| `--ld-fs-micro` | 10px | 徽标、chip、极小计数 | 10、9.5、9 |
| `--ld-fs-icon-lg` | 22px | 顶部返回箭头 | 22 |
| `--ld-fs-icon` | 20px | 关闭、加号 | 20、19 |
| `--ld-fs-icon-sm` | 18px | 更多(⋯)、行首图标、拖拽把手 | 18 |
| `--ld-fs-icon-xs` | 16px | 行尾箭头 / caret / chevron / 勾选 | 17、16 |

字号与图标共用 22px 是刻意的：返回箭头与 `.stat-num` 视觉重量一致。共 14 个令牌、12 个实际字号。

## 4. 顶部栏

原来存在 4 套结构，已收敛为 **2 套**，尺寸写死。

### A. 应用栏 AppBar（有独立标题的页面）

```
height: 44px
返回：图标 22px，30×30 热区，margin-left: -4px（字形左缘对齐内容）
标题：16px / 600，绝对居中（left 50% + translateX(-50%)），max-width 58%，单行省略
右侧文字动作：14px / 600，--ld-accent-deep；禁用 = --ld-muted + opacity .55
右侧图标动作：18px，30×30 热区（加号 20px）
```

适用：`quest/editor`、`skill/study`、`skill/editor`、`skill/builtin`、`skill/preview`、`skill/card-edit`、`review/index`。

共享类在 `styles/shared.css`：`.ld-appbar`、`.ld-appbar-back`、`.ld-appbar-title`、`.ld-appbar-actions`、`.ld-appbar-action`（`.is-quiet` / `.is-disabled`）、`.ld-appbar-icon`。

`skill/preview` 标题原来 14px、`skill/study` 15px、`quest/editor` 17px，统一到 16px；`card-edit` 的返回/保存原来 12px，统一到 14px。

### B. 返回行 + 页面大标题

```
返回行：min-height 24px，文字 12px / --ld-accent
        文案统一 "‹ 目标页"（如 "‹ 技能库"、"‹ 返回"），不再混用 ← 和单独的 ‹
        右侧 meta 12px / --ld-muted
页面标题：28px / 700，margin-top 6px
```

复用 `styles/shared.css` 的 `.top-line`、`.back`。

适用：`skill/chapters`、`skill/catalog`、`skill/favorites`、`review/pick`、`quest/history`，以及无返回的 `growth`、`profile`。

### 逐页现状 → 本次改动

| 页面 | 标题原值 | 返回原值 | 本次改动 |
| --- | --- | --- | --- |
| `quest/index` | 17px 左对齐（固定栏） | 无（tab） | 保留左对齐，17 → 16 |
| `quest/editor` | 17px，flex 居中 | 取消 15px | A 套，16 / 14 |
| `skill/study` | 15px 绝对居中 | 22px 图标 | A 套，16 |
| `skill/editor` | 16px 绝对居中 | 退出 14px | A 套，14 |
| `skill/builtin` | 16px 绝对居中 | 22px 图标 | A 套，已达标 |
| `skill/preview` | 14px 居中 | 12px 文字 | A 套，16 / 22px 图标 |
| `skill/card-edit` | 无（分段控件） | 12px 文字 | A 套，返回 22px，保存 14px |
| `review/index` | `deck-name` 12px 居中 | 12px 文字 | A 套，16 |
| `skill/chapters` / `catalog` / `favorites` / `review/pick` / `quest/history` | 28px | 12px 文字 | B 套，已达标 |
| `profile` / `growth` | 28px | 无 | B 套，已达标 |
| `PixelModal` | 16px / 700 | × 20px | 保持 |
| `ImageViewer` | 12px 页码 | ✕ / ⟳ 20px | 保持 |

## 5. ActionSheet

### 统一结果

只保留 **一种列表样式**：纯文字行 + 取消行，不再提供图标模式。

| 元素 | 原值 | 现值 |
| --- | --- | --- |
| `.as-head-title` | 14 / 700 | 16 / 600 |
| `.as-head-note` | 11 | 11 |
| `.as-title` | 14（`is-icon` 下 700） | 14 / 400 |
| `.as-meta` | 11 / 700 | 11 / 600 |
| `.as-check` | 14 | 16 |
| `.as-cancel` | 14 | 14 |
| `.as-desc` / `.as-icon` | 10 / 20（38×38 图标块） | 已删除 |

配套改动：

- `ActionSheetItem` 去掉 `icon`、`desc` 字段；「从内置库添加」菜单改用纯文字标签。
- 删除 `is-icon` / `is-row` 两套模式与 `.as-icon`、`.as-desc`、`.as-copy` 样式，面板不再根据数据推断外观。
- 所有调用统一显示取消行（原来 4 处以 `cancel-text=""` 隐藏）。
- 删除 `pages/skill/card-edit.vue` 对 `.as-item { height: 56px }`、`.as-title { font-size: 16px }` 的覆写。

### 为什么不用图标

原先 6 处图标模式全部是字符字形（`＋ ✎ ⌫ ≡ → ⌕ ★`），在不同 Android 系统字体下字宽和基线不一致；而 2–3 项的确认型菜单里，图标并不增加信息量。统一为文字行后，行高固定 50px，跨主题、跨设备都稳定。

## 6. 图标尺寸

| 位置 | 原值 | 现值 |
| --- | --- | --- |
| 顶部返回 | 22 / 30×30 | 22 / 30×30 |
| 顶部栏图标动作 | 18 / 19 / 20 | 18（加号 20） |
| 弹窗关闭 | 20 | 20 |
| 行尾箭头 / caret / chevron / 勾选 | 11 / 14 / 16 / 17 | 16 |
| 行首图标（拖拽把手等） | 15 / 18 | 18 |
| 图片查看器左右箭头 | 30 | 30 |

## 7. 落地结果

1. `styles/theme.css` 新增 14 个 `--ld-fs-*` 令牌（主题无关，挂在 `body, .ld-page` 上，三个主题共用）。
2. `styles/shared.css` 新增 A 套顶部栏工具类，并保留 B 套的 `.top-line` / `.back`。
3. 共享层与全部页面替换为令牌，半像素字号全部落到整数档。
4. 顶部栏按第 4 节逐页替换；A 套 7 页、B 套 7 页。
5. 新增 `scripts/check-font-sizes.mjs` + `npm run lint:fonts`：扫描 `.vue` / `.css`，除 `theme.css` 外出现数字字号就失败。

已知例外：`utils/flashcardMarkdown.ts` 里 `rich-text` 的内联 `font-size` 属于富文本内容排版，不参与 UI 字号体系，检查脚本故意跳过。

验收：`npm run lint:fonts`、`npm run typecheck`、`npm test`、`npm run build:h5` 均通过；观感仍需用自定义基座跑一遍真机（H5 预览不能代表 App 的字体渲染）。
