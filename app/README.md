# ListDungeon App

uni-app（Vue3 + TypeScript + Vite）工程，当前处于 MVP 打磨阶段。

> 项目介绍、截图与中英文 README 见根目录：[README.md](../README.md) / [README.en.md](../README.en.md)。
>
> 需要 Node 24+：测试使用内置 `node:sqlite`，无需原生编译。

## 命令

```bash
npm install
npm test          # Vitest：49 个文件、268 个用例，领域规则 + SQLite 数据层
npm run typecheck # tsc 类型检查
npm run format    # Prettier 格式化 src/tests
npm run format:check # 校验格式（CI 用）
npm run dev:h5    # H5 预览（sql.js + localStorage）
npm run build:h5  # H5 构建
npm run dev:app   # 生成 App 资源，用 HBuilderX 运行到真机
npm run build:app # 生成 dist/build/app，用 HBuilderX 导入运行
```

> App 端本地数据库使用 `plus.sqlite`，必须通过 HBuilderX 自定义基座或云打包运行。
> 首次运行前确认 `manifest.json` 已启用 `app-plus.modules.SQLite`；标准基座可能没有该模块。
> `@dcloudio/*` 已锁定为 `3.0.0-5020620260917001`（编译器 5.26），同时匹配 HBuilderX 本地基座与云打包 SDK 5.26。不要单独升级。
> 云打包前必须把 `src/manifest.json` 的占位 `appid` 换成真实 DCloud AppID（HBuilderX 里点「重新获取」）。
> `app-plus.distribute.android.permissions` 必须是 `<uses-permission android:name="..."/>` 字符串数组，HBuilderX 会按 XML 校验；填纯权限名或空数组可能报「格式不正确」。
> 本地提醒使用 `src/uni_modules/listdungeon-notify` UTS 原生插件；CLI 构建需要 `@dcloudio/uni-uts-v1`，Kotlin/Swift 混编需要 HBuilderX 自定义基座。
> H5 端使用 `sql.js` + localStorage，仅用于浏览器预览与手动验收，不用于性能测试。

## 已实现

- 讨伐页：真实任务列表、新增弹窗、三档难度、完成/撤销、XP toast、升级弹层
- 任务：编辑标题/难度/开始日期/备注、tombstone 删除、重做沿用首次奖励
- 任务高级表单：独立新增/编辑页、提醒时间、重复规则、多步骤勾选、备注展示、重复任务生成下期实例
- 拖拽排序：未完成任务长按拖动、收藏夹长按拖动，顺序持久化（H5 鼠标长按同样可用）
- 本地提醒：UTS 原生插件（Android AlarmManager / iOS UNUserNotificationCenter）、精确取消、开机重排、H5 浏览器通知回退
- 技能库：技能系列表、卡片新增、到期/新卡统计
- 卡片：详情、编辑、tombstone 删除、收藏、题面/答案搜索、新卡/到期/薄弱/掌握筛选
- 牌组：重命名、删除（卡片一并 tombstone，历史与经验保留）
- 章节：技能分支、卡片归组、改名/上下移/删除、卡片移动分支
- 排序：卡片与章节上下移、排序模式、收藏夹拖拽排序
- 收藏夹：跨技能系聚合、取消收藏
- 学习计划：每天新学上限（含轻松/标准/冲刺档位）、复习上限（自动 = 新学 × 10）、目标保留率
- 复习页：到期优先队列、每天新学与复习上限、查看答案、三档评分、本轮总结
- 成长页：真实等级、经验来源、30 天热力图、7 天 XP、技能掌握
- 数据备份：导出为文件、从文件导入
- ULID 主键、IANA 时区 `localDate`
- XP：任务 10/20/40，复习统一 4
- 等级：`needXP(L)=50+30×(L-1)`，Lv.99 封顶
- MVP 调度：认识 1/3/7/14/30 天，模糊减半，忘记 10 分钟
- SQLite v2 schema、v1→v2 迁移、串行写队列、`BEGIN IMMEDIATE` 事务
- 任务完成 / 撤销补偿事件、复习记录、同周期 XP 幂等
- 每日统计重算、连续行动
- JSON 导出 / 合并导入（事件并集 + 实体 LWW）
- H5 `sql.js` 适配与 localStorage 快照

## 目录

```text
src/domain/        纯 TS 业务规则（禁止 import uni/plus）
src/data/          SQLite、Repository、命令、导出导入
src/platform/      plus.sqlite 适配与数据库门面
src/pages/         任务、日历、技能库、技能系、复习、成长、设置
tests/             Vitest 用例
```

## 测试覆盖的验收场景

- AC-01 任务经验与首次升级
- AC-02 复习经验与技能成长
- AC-03/04 三档评分同经验、忘记不惩罚
- AC-05 连续升级与溢出
- AC-06 撤销完整一致
- AC-07 重启后状态不丢
- 导出导入后经验、等级、记忆状态一致
