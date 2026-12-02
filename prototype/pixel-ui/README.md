# 像素羊皮卷 · 原型与实现说明

日期：2026-12-02

## 结论

已落地。保留原来的米白纸底 `#F5F0E6`、纸卡 `#FBF7ED`、墨色 `#3B3A36` 和苔绿 `#6B7F63`，只把「形体」像素化：切角铁框、分段经验条、12×12 图标、手绘像素场景。

因为仍是浅色主题，状态栏、页面底色和原生配置不需要反转。晴空（`.theme-adaptly`）保持原样：悬浮胶囊底栏、蓝色/荧光绿、圆角卡片全部不动。

## 原型文件

- 总览：`prototype/pixel-ui/index.html`
- 单屏：`index.html?screen=1` … `?screen=8`
- 截图：`prototype/shots/pixel-ui-board.png`、`pixel-*.png`

## 设计映射

| 原羊皮卷 | 像素羊皮卷 |
| --- | --- |
| 米白纸底 `#F5F0E6` | 保留，叠原 `parchment-bg.jpg` 纹理并压低对比 |
| 深墨描边、直角 | 墨色 2px 外框 + 米白 1px 内线 + 两级切角（6px） |
| 苔绿主按钮 | 保留苔绿 `#6B7F63`，加像素高光、底部暗边和切角 |
| 纸片标签、页码框 | 槽位式 chip / 小铁框，选中为苔绿实心 |
| 细正文 | Fusion Pixel 12px 网格，12 / 14 / 16 / 22 / 30 阶梯 |
| 进度条 | 分段经验条，苔绿 / 青 / 墨分语义 |
| 场景照片头图 | 3 张手绘像素场景（262×196 → 786×588，NEAREST） |
| 纸纹与罗盘 | 保留纸纹，去掉罗盘水印；纸纹只作低对比底，不压正文 |
| 底栏荧光绿圆 | 羊皮卷用 4 个米色物品槽，选中苔绿；晴空仍用悬浮胶囊 |
| 深墨文字 | 保留，辅以棕褐 `#7A6244`、沙金 `#C98F4E`、陶红 `#B96A5B` |

12 色限定：`#3B3A36` 墨、`#7A6244` 棕、`#C0A574` 沙、`#E6D3AA` 纸、`#FBF7ED` 米白、`#4F6149` 深苔、`#6B7F63` 苔绿、`#9AAE8F` 浅苔、`#6B8A8A` 青、`#C98F4E` 沙金、`#B96A5B` 陶红、`#D8CFC0` 线。

## 已落地的改动

1. `app/src/styles/theme.css`
   - `--ld-frame`（墨色 SVG border-image）、`--ld-chamfer`、纸纹、任务卡、sheet、导航、按钮、进度条。
   - 设置面板 / 复习卡 / 弹层使用 6px 切角框；编辑器子任务与标签卡同样处理。
2. `app/src/styles/pixel-icons.css` + `components/pixel/PixelIcon.vue`
   - 16 枚 12×12 像素图标：讨伐 / 技能 / 成长 / 设置 / 完成 / 开始 / 新增 / 编辑 / 删除 / 收藏 / 提醒 / 搜索 / 关闭 / 返回 / 更多 / 展开。
   - 用 CSS mask 实现，App/H5 通用；晴空仍用原来的线稿 mask 图标。
3. `components/TabBar.vue`
   - `.theme-paper`：4 个物品槽 + 苔绿选中，保留原有滑动 indicator。
   - `.theme-adaptly`：原悬浮胶囊与圆形指示器不变。
4. 共享组件的双轨
   - `QuestTaskRow / TagFilterBar / TaskSteps / ActionSheet / PixelModal / 编辑器 / 收藏页`：羊皮卷显示像素图标，晴空显示原来的文字符号（✓ / ⋯ / × / ★ / +），通过主题类切换，不改晴空行为。
5. `platform/scenery.ts`
   - 每个主题一套场景：羊皮卷用 `pixel-*.png`（手绘），晴空继续用 `fantasy-*.jpg`；随机下标仍共用。
6. `stores/theme.ts`
   - 主题显示名改为「像素羊皮卷」，id 仍为 `paper`，已有本地偏好不丢。

## 验证

- `npm run typecheck`：通过
- `npm test`：31 个测试文件 / 148 个用例通过
- `npm run lint:fonts`：通过
- `npm run build:h5` / `npm run build:app`：通过

H5 预览截图：

- `prototype/shots/app-quest.png`
- `prototype/shots/app-editor.png`
- `prototype/shots/app-settings.png`
- `prototype/shots/app-growth.png`
- `prototype/shots/app-skill.png`（mock 无牌组，显示空态）
- `prototype/shots/app-review.png`（mock 无卡片，显示空态）
- `prototype/shots/app-adaptly-quest.png`（晴空回归：胶囊底栏 + 原照片）
- `prototype/shots/app-adaptly-settings.png`

## 晴空底栏回归修复

- 原始实现（`git show HEAD:app/src/components/TabBar.vue`）：`.tabbar-indicator` 用 `--ld-nav-active-bg`，`.tabbar-item::before` 用 `--ld-nav-item-bg`，`.tabbar-item` 没有 `z-index`。
- 这次加物品槽时给 `.tabbar-item` 加了 `z-index: 2`，使 item 的灰色 `::before` 圈盖住了下面的 indicator，晴空选中胶囊看起来像浅灰。
- 已移除该 `z-index`：晴空选中胶囊恢复 `#DDFF49`，未选中 `#EDEDF0`；羊皮卷仍是苔绿方槽。


## 风险与边界

- `border-image` + `clip-path` + CSS mask 在 Android WebView（Chromium）可用，但像素框和图标仍需真机走查一次。
- 浅色对比度：正文 `#4A463F` on `#FBF7ED` 足够；次要说明 `#8A8175` 只用于 caption。
- 墨色 6px 框在小屏上偏重；实现已限定在设置面板、复习卡、弹层和编辑器的容器卡上，列表行仍是 1px 细边。
- 像素字非 12 的倍数会轻微不匀，沿用现有字号阶梯。
- 晴空目前只验证了任务页与设置页，建议再走一遍复习/技能页确认共享组件的文字符号分支。
