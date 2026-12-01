# 方向确认记录

日期：2026-11-29  
项目：ListDungeon

## 已展示

- 方向 A｜远征手账：`design-demos/dir-1.html`
- 方向 B｜战术终端：`design-demos/dir-2.html`
- 方向 C｜时间纵轴：`design-demos/dir-3.html`
- 方向 D｜像素远征：`design-demos/dir-4.html`
- 展示板截图：`design-demos/shots/dir-1.jpeg` ～ `dir-4.jpeg`
- 总览：`design-demos/index.html`

## 用户选择

> 直接把 D 定为正式方向

## 执行决定

- 正式视觉方向：**D｜像素远征**
- 视觉语言：像素框体、硬边倒角、无圆角面板、分段 XP 槽；Fusion Pixel 用于英文标签/数字/12px 小字，中文大字号使用系统无衬线以保证清晰。
- 配色：**米白复古**——低饱和米白纸面 + 暖灰描边 + 灰绿 + 陶土红 + 灰青；替换原深色方案。
- 图标：来自 `D:\Project\game\pixel-search-zh`，使用卷轴、书、药水、头盔与骑士头像；图库 CC0 1.0。
- 正式原型：已删除，界面以 `app/` 实现和 `prototype/shots/` 截图为准
- 正式版新增：完成全部任务触发 `Lv.07 → Lv.08` 升级弹层；等级显示由实际状态驱动。
- 讨伐页：不显示底部技能卡入口；已完成任务自动移到列表下方，取消完成回到原序。
- 底部导航：使用项目原有 SVG 像素图标，不使用图片素材。
- 离线交付：当前源文件依赖 CDN 加载字体与 React；本机 Python Playwright 安装失败，暂未生成离线版。
