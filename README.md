<p align="center">
  <img src="docs/screenshots/banner-zh.png" alt="ListDungeon — 待办即冒险任务，闪卡即技能" />
</p>

<h3 align="center">待办即冒险任务，闪卡即技能</h3>

<p align="center">
  本地优先的待办 + 间隔重复应用 · uni-app / Vue 3 / TypeScript
  <br />
  <a href="README.en.md">English</a> · 简体中文
</p>

## 界面

| 冒险任务 | 四象限 | 任务日历 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/zh/quest-home.png" width="240" alt="冒险任务" /> | <img src="docs/screenshots/zh/quadrant.png" width="240" alt="四象限" /> | <img src="docs/screenshots/zh/calendar.png" width="240" alt="任务日历" /> |
| **技能库** | **复习** | **成长** |
| <img src="docs/screenshots/zh/skill-library.png" width="240" alt="技能库" /> | <img src="docs/screenshots/zh/review-answer.png" width="240" alt="复习" /> | <img src="docs/screenshots/zh/growth.png" width="240" alt="成长" /> |
| **专注** | **设置** | **任务编辑** |
| <img src="docs/screenshots/zh/focus.png" width="240" alt="专注" /> | <img src="docs/screenshots/zh/settings.png" width="240" alt="设置" /> | <img src="docs/screenshots/zh/task-editor.png" width="240" alt="任务编辑" /> |

> 截图来自 H5 预览（390×844）；英文界面见 [English README](README.en.md)。

## 功能

**任务**
一个任务就是一次冒险。支持 10 / 20 / 40 XP 三档难度、开始日期、截止日期、提醒、重复规则、子任务、标签（独立定义与配色）、备注和拖拽排序。未开始的重复任务进入「未来」区，已完成的记录自动下移；长标题、URL、emoji 都有对应处理。

**四象限**
按艾森豪威尔矩阵把待办分成「重要且紧急 / 重要不紧急 / 不重要但紧急 / 不重要不紧急」四格。支持拖拽换格、在格内直接添加和移入未分类任务；只做整理，不参与 XP、统计或复习调度。

**任务日历**
月历里一次性任务按「截止日 ?? 开始日」落格，重复任务按每期开始日展开，并投影到截止日为止（超过截止日不再重复）；已完成任务按完成日归档。每个任务在创建时随机分配一种浅色（与四象限无关），日历里用底色区分；格子直接显示任务标题并标注节日。可切换「全部 / 待完成 / 已完成」，点击日期查看当天任务，未排期任务单独列出；任务行仍可直接完成、撤销、编辑或删除。

**闪卡**
牌组、章节、收藏夹和学习卡池。复习支持手势滑卡（右认识 / 左忘记 / 上模糊 / 下滑过）和按钮评分两种模式，按 FSRS 或 MVP 间隔调度；每日新学与复习上限自动计算，新卡手动挑选。

**成长**
任务、复习、专注共用一套经验与等级。成长页展示经验来源、活跃热力图（近 3 个月）、学习量柱状图（含 7 天预测）、个人遗忘曲线和专注统计。

**专注**
25 / 35 / 45 分钟或自定义倒计时，也可以正向计时。到点后进入「心流」继续累计，结束时按实际专注时长折算休息；一轮里可以换任务，结束时按任务分段入库。支持环境音乐、常驻通知和任务完成。

**本地优先**
App 使用 `plus.sqlite`，H5 预览使用 `sql.js + localStorage`。数据写入采用事件溯源，删除使用 tombstone，撤销通过补偿事件完成；支持 JSON 文件导出与合并导入。

**双语与主题**
中英文即时切换，任务、卡片内容保持原样。提供「像素风 / 现代风」两套主题，以及「冒险 / 普通」两套文案模式；普通模式隐藏经验与等级，但数据照常记录。

**提醒与题库**
本地提醒由 UTS 原生插件实现（Android AlarmManager / iOS UNUserNotificationCenter），支持精确取消、开机重排和点击深链到任务。内置小林coding 23 个牌组、1657 道题，可按章节添加。

## 快速开始

需要 Node 24+。

```bash
cd app
npm install
npm run dev:h5      # 浏览器预览（sql.js）
npm test            # 领域规则 + SQLite 数据层
npm run typecheck
npm run build:h5
```

运行 App：

```bash
npm run build:app
```

然后用 HBuilderX 导入 `app/dist/build/app`，使用自定义基座运行。首次运行前确认：

- `manifest.json` 已启用 `app-plus.modules.SQLite`
- 已替换为真实 DCloud AppID
- `@dcloudio/*` 保持在 `3.0.0-5020620260917001`（编译器 5.26）

## 云同步（WebDAV）

设置 → 数据 → 云同步 填 WebDAV 地址（坚果云 `https://dav.jianguoyun.com/dav`）、账号与应用密码，点「立即同步」即可和桌面端合并数据。

- 远端布局：`listdungeon-devices.json` + 每台设备一个 `listdungeon-<设备 id>.manifest.json` / `.snapshot.json` / `.changes-<序号>.json`
- 增量：只上传本机未同步的改动；每 50 条变更或 2 MB 压缩一次快照
- 兼容：首次同步会先导入旧版的 `ListDungeon/listdungeon-sync.json`
- 首次使用请先在桌面端同步一次，或提前在网盘里建好 `ListDungeon` 文件夹
- 加密口令可选，格式与桌面端一致（PBKDF2 + AES-GCM）
- 加密依赖运行时的 WebCrypto；如果 App 提示「当前环境不支持加密」，先把两端口令留空使用明文同步
- 同步任务、技能、复习、专注记录与便签；主题等界面偏好仍按设备保存

## 技术栈

| 层 | 选型 |
| --- | --- |
| 客户端 | uni-app（Vue 3 + TypeScript + Vite + Pinia） |
| 本地数据 | SQLite（`plus.sqlite` / `sql.js`）、事件溯源、ULID |
| 调度 | FSRS-6，保留 MVP 间隔降级 |
| 国际化 | vue-i18n，中 / 英即时切换 |
| 提醒 | UTS 原生插件，Android / iOS |
| 同步 | WebDAV（坚果云）单文件合并，支持加密；Spring Boot + PostgreSQL 方案保留 |

## 目录

```text
app/src/domain      纯 TypeScript 业务规则
app/src/data        SQLite、Repository、命令、服务、导出导入
app/src/platform    平台适配（plus.sqlite、sql.js、通知、备份）
app/src/pages       任务、日历、技能、复习、成长、设置
app/src/i18n        中英文案
app/tests           Vitest 用例
docs/               PRD、架构、动效、i18n、验证与截图
```

## 文档

- [文档索引](docs/README.md)
- [产品需求 PRD](docs/PRD.md)
- [技术架构](docs/tech-architecture.md)
- [动效规范](docs/motion.md)
- [国际化](docs/i18n.md)
- [真机验证清单](docs/m0-device-verification.md)

## License

代码以 [MIT](LICENSE) 协议开源。内置题库、场景插画和字体遵循各自授权，说明保存在 `docs/`。

---

<p align="center">
  <sub>ListDungeon · Local-first todos and spaced repetition</sub>
</p>
