# ListDungeon 技术方案

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.1 |
| 更新日期 | 2026-12-01 |
| 对应需求 | `PRD.md` v0.4 |
| 当前阶段 | MVP 已实现，进入打磨与真机验证 |
| 客户端 | uni-app（Vue3 + TypeScript + Vite + Pinia），Android 优先，iOS 后置 |
| 本地存储 | SQLite（App：`plus.sqlite`；H5 调试：`sql.js` + localStorage 快照） |
| 后端 | Spring Boot 3 + PostgreSQL，仅做同步，不做业务重算（P1，尚未实现） |
| 同步模型 | 不可变事件求并集 + 实体最后写入者胜（LWW）（P1，尚未实现） |

---

## 0. 决策摘要

| 决策 | 结论 | 理由 |
| --- | --- | --- |
| 客户端框架 | uni-app Vue3 + TS，**不用 uni-app x** | 生态成熟；`ts-fsrs` 可直接用；像素风需要完整 CSS/SVG/Canvas/字体能力 |
| 首发平台 | Android 先发，iOS 闭环验证后再上 | 证书、审核、备案成本低，迭代快 |
| 本地数据库 | SQLite，不用 `uni.setStorage` | PRD 要求「任务状态 + XP 事件同事务」，且数据量会到十万行级 |
| 数据模型 | 事件溯源：不可变事件 + 派生状态 | 天然满足幂等、撤销补偿、多设备合并 |
| 主键 | ULID（26 位、按时间有序） | 离线可生成、跨设备不冲突、可按时间排序 |
| 冲突策略 | 事件求并集；实体 LWW；派生状态重算 | 不需要 CRDT，复杂度可控 |
| 服务端职责 | 鉴权、事件去重入库、变更流下发、账号删除 | 服务端重算业务会导致两端规则漂移 |
| 备份 | 导出/导入提升为 **P0** | 本地优先的最大风险是卸载即清零 |
| 加密 | MVP 不做端到端加密，仅 TLS + 系统沙盒 | SQLCipher 需原生插件；E2EE 会阻断后续搜索与 AI 制卡 |

---

## 1. 总体架构

```text
┌──────────────────────────────────────────────────────────┐
│ uni-app 客户端（Android / iOS / H5 调试）                  │
│                                                          │
│  pages/          像素风页面：冒险任务 / 技能 / 复习 / 成长 / 设置 │
│  components/     自绘组件：Panel/Button/Progress/Modal/ActionSheet/闪卡 │
│  stores/         Pinia：只存界面状态与派生快照                │
│  domain/         纯 TS：XP、等级、调度、事件归约（零 uni.*）   │
│  data/           命令 + 查询 + 迁移 + 导入导出                 │
│  platform/       各端适配：SQLite / 通知 / 文件               │
└───────────────┬──────────────────────────────────────────┘
                │ 可选：登录后同步（P1，尚未实现）
                ▼
┌──────────────────────────────────────────────────────────┐
│ Spring Boot 3 + PostgreSQL（未实现）                       │
│  /auth        登录、刷新、注销                              │
│  /sync/push   批量事件 + 实体版本，按 eventId 幂等            │
│  /sync/pull   按 serverSeq 游标下发变更流                    │
└──────────────────────────────────────────────────────────┘
```

核心原则：

1. **本地是唯一事实来源（local-first）**。任何功能在断网、未登录、后端不可用时必须完整可用。
2. **业务规则只存在于 `domain/`**。服务端不实现等级公式、不实现 FSRS、不重算统计。
3. **写路径只有一条**：所有变更走「命令 → 事务 → 事件 → 派生状态 → Outbox」，禁止页面直接改表。
4. **可重算**：等级、统计、连续行动、记忆状态都能从事件和复习记录重建。

---

## 2. 目录结构

```text
ListDungeon/
├─ app/                          # uni-app CLI 工程（package.json 在这层）
│  ├─ src/
│  │  ├─ pages/
│  │  │  ├─ quest/               # 冒险任务：列表 / 档案 / 新增编辑
│  │  │  ├─ skill/               # 技能库：首页 / 技能系详情 / 学习选卡 / 内容编辑 / 章节 / 内置库 / 收藏夹 / 卡片编辑与预览
│  │  │  ├─ review/              # 复习 / 选择新卡
│  │  │  ├─ growth/              # 成长
│  │  │  └─ profile/             # 设置
│  │  ├─ components/             # ActionSheet、TabBar、FlashcardView、ImageViewer、DragScrollLock 等
│  │  ├─ components/pixel/       # 像素按钮、输入、进度、弹层
│  │  ├─ stores/                 # character / quest / skill / review / settings / theme / tabNav
│  │  ├─ domain/                 # 纯 TS，禁止 import uni / plus
│  │  │  ├─ xp.ts                # needXP、等级换算、升级区间
│  │  │  ├─ scheduler/           # schedule 接口 + FSRS-6 调度（保留 mvp/v2 作回退）
│  │  │  ├─ reducers/            # 事件归约：应用/撤销/合并
│  │  │  ├─ stats.ts             # 日统计、连续行动、来源分布
│  │  │  └─ types.ts
│  │  ├─ data/
│  │  │  ├─ commands/            # 写路径：任务 / 技能系 / 卡片 / 复习 / 导入
│  │  │  ├─ services/            # 查询：任务、技能、成长、复习队列
│  │  │  ├─ sqlite/              # DDL、迁移、事务队列
│  │  │  └─ transfer/            # 导出 / 合并导入 / 替换导入
│  │  ├─ platform/               # db、reminder、backup、scenery、confetti、device
│  │  └─ styles/                 # shared.css、theme.css（两套主题变量）
│  ├─ vite.config.ts
│  └─ package.json
├─ server/                       # Spring Boot 3（计划中，未创建）
├─ contracts/                    # 同步 DTO JSON Schema + 测试向量（计划中，未创建）
└─ docs/                         # PRD、架构、动效、i18n、验证与截图
```

`contracts/` 是后续同步阶段的验收基线：同一组事件输入必须得到同一份 XP、等级、到期时间。当前 MVP 阶段尚未创建，两端一致性依靠 `app/tests` 覆盖。

---

## 3. 客户端分层与依赖规则

```text
pages ──► stores ──► commands ──► SQLite
  │                    │
  └──────► domain ◄────┘        （纯函数，无 IO）
```

强制规则（用 ESLint `no-restricted-imports` 落地）：

| 层 | 可以依赖 | 禁止依赖 |
| --- | --- | --- |
| `domain/` | 仅 TS 标准库 | `uni`、`plus`、Vue、Pinia、任何 IO |
| `data/` | `domain/`、平台适配接口 | 页面、store |
| `stores/` | `domain/`、`data/` | 直接调 `uni.request` |
| `pages/` | `stores/`、组件 | 直接读写数据库 |

`domain` 里所有函数都显式接收 `now: number`、`tz: string`，不允许内部调用 `Date.now()`。这是跨设备重算一致的前提。

---

## 4. 数据模型

### 4.1 SQLite 初始化

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
```

`plus.sqlite` 是单连接异步 API，所有写操作必须经过一个**串行写队列**（`AsyncQueue`），禁止并发 `executeSql`。事务优先用 `BEGIN IMMEDIATE / COMMIT / ROLLBACK` 语句实现；若目标机型上 `plus.sqlite.transaction` 有兼容问题，以实测结果为准。

### 4.2 核心表

```sql
-- 元信息：schema 版本、设备 ID、同步游标
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 任务
CREATE TABLE task (
  id          TEXT PRIMARY KEY,          -- ULID
  title       TEXT NOT NULL,
  note        TEXT,
  difficulty  TEXT NOT NULL DEFAULT 'normal', -- easy | normal | hard
  tags        TEXT NOT NULL DEFAULT '[]',    -- v7：标签 JSON 数组
  quadrant    TEXT,                      -- v17：q1-q4；NULL = 未分类，不参与经验/统计
  due_at      INTEGER,                   -- epoch ms，可空
  remind_at   INTEGER,                   -- v5：提醒时间
  repeat_rule TEXT NOT NULL DEFAULT 'none', -- v5：none/daily/weekdays/weekly/monthly/yearly/custom
  status      TEXT NOT NULL DEFAULT 'open',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,          -- LWW 依据
  updated_by  TEXT NOT NULL,             -- deviceId，平局裁决
  deleted_at  INTEGER,                   -- tombstone，禁止物理删除
  rev         INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ix_task_due ON task(status, due_at);
CREATE INDEX ix_task_quadrant ON task(status, quadrant, sort_order); -- v17

-- 任务完成实例（同一 occurrence 只能有一个未撤销的完成）
CREATE TABLE task_completion (
  id              TEXT PRIMARY KEY,
  task_id         TEXT NOT NULL,
  occurrence_id   TEXT NOT NULL,         -- 如 taskId:2026-11-29
  completed_at    INTEGER NOT NULL,
  reversed_at     INTEGER,
  reward_event_id TEXT,
  reverse_event_id TEXT,
  spawned_task_id TEXT                 -- v5：重复任务生成的下期实例
);
CREATE UNIQUE INDEX ux_completion_active
  ON task_completion(occurrence_id) WHERE reversed_at IS NULL;

-- 任务步骤（v5；步骤不单独发 XP）
CREATE TABLE task_step (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  rev        INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ix_task_step ON task_step(task_id, sort_order);

-- 技能系（牌组；章节也是 deck，parent_id 指向技能系）
CREATE TABLE deck_group (                     -- v18：技能系分组
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  rev        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE deck (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  parent_id            TEXT,                    -- 章节时指向所属技能系
  group_id             TEXT,                    -- v18：所属分组；NULL = 未分组
  builtin_id           TEXT,                    -- 内置技能系来源 ID
  builtin_version      INTEGER NOT NULL DEFAULT 0,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  updated_by           TEXT NOT NULL,
  deleted_at           INTEGER,
  rev                  INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ix_deck_group_order ON deck(group_id, sort_order); -- v18

-- 卡片
CREATE TABLE card (
  id         TEXT PRIMARY KEY,
  deck_id    TEXT NOT NULL,
  chapter_id TEXT,                              -- v4：技能分支（deck.parent_id 指向的 deck）
  front      TEXT NOT NULL,
  back       TEXT NOT NULL,
  source     TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,        -- v4：手动排序
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at INTEGER,
  rev        INTEGER NOT NULL DEFAULT 1,
  is_favorite INTEGER NOT NULL DEFAULT 0,   -- v3：收藏
  favorite_order INTEGER NOT NULL DEFAULT 0 -- 收藏夹拖拽排序
);
CREATE INDEX ix_card_deck ON card(deck_id, deleted_at);

-- 记忆状态（派生 + 物化，便于查到期队列）
CREATE TABLE memory_state (
  card_id          TEXT PRIMARY KEY,
  last_interval_days REAL NOT NULL DEFAULT 0,
  due_at           INTEGER,
  schedule_id      TEXT,
  last_rating      TEXT,
  review_count     INTEGER NOT NULL DEFAULT 0,
  stability        REAL,                          -- FSRS 稳定性
  difficulty       REAL,                          -- FSRS 难度
  retrievability   REAL,                          -- 预留
  updated_at       INTEGER NOT NULL,
  first_reviewed_at        INTEGER,               -- v2：首次复习时间
  first_review_local_date  TEXT,                  -- v2：首次复习本地日期
  in_study_pool    INTEGER NOT NULL DEFAULT 1,    -- v8：是否在学习卡池
  study_added_local_date TEXT,                    -- v8：最近加入学习卡池的本地日期
  fsrs_state       INTEGER NOT NULL DEFAULT 0,    -- v11：0 New / 1 Learning / 2 Review / 3 Relearning
  fsrs_lapses      INTEGER NOT NULL DEFAULT 0,    -- v11：FSRS 累计遗忘次数
  fsrs_last_review INTEGER                        -- v11：FSRS 最近一次复习时间
);
CREATE INDEX ix_memory_due ON memory_state(due_at);
CREATE INDEX ix_memory_first_new ON memory_state(first_review_local_date);

-- 复习记录（不可变；用于重算记忆状态）
CREATE TABLE review (
  id                    TEXT PRIMARY KEY,
  card_id               TEXT NOT NULL,
  schedule_id           TEXT NOT NULL,            -- 本次评分所属周期，重试时不变
  next_schedule_id      TEXT NOT NULL,            -- 下次到期使用的新周期
  rating                TEXT NOT NULL,            -- again | hard | good
  reviewed_at           INTEGER NOT NULL,
  local_date            TEXT NOT NULL,            -- v2：复习发生时的本地日期
  elapsed_days          REAL,
  scheduled_interval_days REAL,
  review_duration_ms    INTEGER,
  stability_before      REAL,
  stability_after       REAL,
  difficulty_before     REAL,
  difficulty_after      REAL,
  next_due_at           INTEGER,
  is_reward_eligible    INTEGER NOT NULL,
  algo_version          TEXT NOT NULL,
  device_id             TEXT NOT NULL
);
-- 同一 scheduleId 允许多条记录（10 分钟重试），XP 由 action_event.dedupe_key 控制
CREATE INDEX ix_review_card_schedule ON review(card_id, schedule_id);
CREATE INDEX ix_review_card_time ON review(card_id, reviewed_at);

-- 行动事件（XP 的唯一来源，不可变）
CREATE TABLE action_event (
  event_id        TEXT PRIMARY KEY,               -- ULID
  type            TEXT NOT NULL,                  -- task_completed | task_reversed | review_recorded | server_reconcile
  source_type     TEXT NOT NULL,                  -- task | review | server
  source_id       TEXT NOT NULL,
  dedupe_key      TEXT NOT NULL,                  -- task:{taskId}:{occurrenceId} / review:{cardId}:{scheduleId}
  xp              INTEGER NOT NULL,               -- 撤销为负数
  occurred_at     INTEGER NOT NULL,
  local_date      TEXT NOT NULL,                  -- YYYY-MM-DD，写入时按 tz 固化
  tz              TEXT NOT NULL,                  -- IANA，如 Asia/Shanghai
  reverses_event_id TEXT,
  algo_version    TEXT,
  app_version     TEXT NOT NULL,
  device_id       TEXT NOT NULL,
  seq             INTEGER NOT NULL,               -- 每设备单调递增
  payload         TEXT,                           -- JSON：复习事件内嵌完整 review + 状态迁移
  synced_at       INTEGER
);
CREATE INDEX ix_event_date ON action_event(local_date);
CREATE INDEX ix_event_dedupe ON action_event(dedupe_key);
CREATE INDEX ix_event_seq ON action_event(seq);

-- 日统计缓存（可整表重建，不是权威数据）
CREATE TABLE daily_stat (
  local_date  TEXT PRIMARY KEY,
  task_count  INTEGER NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  xp_gained   INTEGER NOT NULL DEFAULT 0,
  level_up_count INTEGER NOT NULL DEFAULT 0,
  active_flag INTEGER NOT NULL DEFAULT 0
);

-- 待同步队列
CREATE TABLE outbox (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,                      -- event | entity
  ref_id      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT
);

-- 同步状态
CREATE TABLE sync_state (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  cursor        INTEGER NOT NULL DEFAULT 0,
  last_sync_at  INTEGER,
  last_error    TEXT
);
```

### 4.3 为什么 XP 不需要事件重放

XP 是加法的：`totalXP = SUM(action_event.xp)`，撤销是一条负数事件。因此：

- 不需要每次启动遍历全部历史。
- 撤销天然是「加一条负事件」，不需要修改旧数据。
- 等级是 `totalXP` 的纯函数（见 5.2），可以 O(1) 算出。
- 「可从事件复算」的要求由 `SUM` + 纯函数满足，不需要物化累加值。

只有记忆状态和统计需要按事件聚合，且都能在 SQL 里完成。

---

## 5. 领域规则

### 5.1 经验

| 来源 | XP |
| --- | ---: |
| 轻松任务 | 10 |
| 标准任务 | 20 |
| 困难任务 | 40 |
| 有效复习（三档相同） | 4 |
| 撤销任意行动 | 取反 |

`xpForTask(difficulty)` 与 `xpForReview()` 从配置表读取，配置版本写入 `app_version` / `algo_version`，便于回溯。

### 5.2 等级

```ts
needXP(L) = L >= 99 ? Infinity : 50 + 30 * (L - 1)

function levelFromTotalXP(total: number): {
  level: number; currentLevelXP: number; needXP: number; totalValidXP: number
}
```

要求：

- `Lv.99` 封顶，累计经验继续增长，但不产生新升级。
- 单次行动可跨多级，升级提示只展示最终等级。
- 撤销导致总经验下降时，等级同步下降，界面提示「经验已回退」。

`contracts/fixtures/level.json` 固定 AC-01、AC-05、Lv.99 边界的输入输出。

### 5.3 调度接口

```ts
export interface Scheduler {
  readonly version: string;
  schedule(input: {
    rating: 'again' | 'hard' | 'good';
    state: MemoryStateSnapshot;
    now: number;
  }): {
    nextState: MemoryStateSnapshot;
    intervalDays: number;
    dueAt: number;
  };
}
```

- `fsrs-6`（当前默认）：`ts-fsrs`，目标保留率来自设置；忘记/新卡模糊进入 10 分钟学习步，沿用同一 `scheduleId`。
- `mvp/v2`（保留回退）：认识 1/3/7/14/30 天，模糊减半，忘记 10 分钟。
- 复习记录保存 `stabilityBefore/After`、`difficultyBefore/After`、`elapsedDays`、`scheduledInterval`、`reviewDurationMs`、`algoVersion`。
- 算法版本只增不改：迁移时保留旧版本实现，历史复习仍用其原始版本重算。

### 5.4 技能等级

```ts
good  -> min(5, level + 1)
hard  -> level
again -> max(0, level - 1)
```

技能等级只影响展示，不影响 XP，不参与调度计算。

---

## 6. 写路径与一致性

### 6.1 单次操作流程

以「完成任务」为例：

```text
1. 页面调用 command.completeTask(taskId, occurrenceId)
2. 进入串行写队列，BEGIN IMMEDIATE
3. 校验 ux_completion_active，插入 task_completion
4. 插入 action_event（xp=+20, dedupe_key=task:{id}:{occurrence}）
5. 更新 daily_stat 缓存
6. 插入 outbox(kind=event, ref_id=eventId)
7. COMMIT
8. 用事务返回的数据更新 Pinia（不重新全量查询）
9. 触发 +XP / 升级反馈
```

任何一步失败都 `ROLLBACK`，页面显示可重试，不出现「任务已完成但经验没记」。

### 6.2 幂等

三层保护：

1. UI：请求进行中禁用按钮。
2. 数据：`task_completion` 的部分唯一索引；复习不靠唯一索引，而由 `action_event.dedupe_key` 保证同一 `cardId + scheduleId` 只发一次 XP，允许同一周期存在多条重试记录。
3. 事件：`event_id` 主键；服务端 `(user_id, event_id)` 唯一。

### 6.3 撤销

- 取消完成：写 `task_reversed` 事件，`xp = -原值`，`reverses_event_id = 原 eventId`；`task_completion.reversed_at` 置位。
- 重新完成：新插入 completion，新发一条正 XP 事件。由于旧事件已被撤销，净额仍是一次奖励。
- 复习不支持用户撤销（MVP）；纠错放 P2。
- 撤销后重新计算等级与统计；若等级下降，明确提示而不是静默。

### 6.4 多设备重复行动

两台设备离线完成同一 `occurrenceId` 时，会出现两条 `eventId` 不同但 `dedupe_key` 相同的事件。处理：

- 服务端 push 时按 `(user_id, dedupe_key)` 查活跃奖励事件。
- 保留 `occurred_at` 最早的一条，另一条不计数。
- 服务端生成 `server_reconcile` 事件（`xp = -重复值`，`reverses_event_id = 被裁决事件`），写入变更流。
- 两台设备按 `serverSeq` 应用后，XP 收敛到一次奖励。
- 本地 UI 在收到裁决后提示「另一台设备已完成该任务，经验不重复计算」。

这条规则同时适用于 `review:{cardId}:{scheduleId}`。

### 6.5 提前复习

当 `memoryState.dueAt > now` 时：

- 仍然更新记忆状态与下次到期时间，但不发 XP。
- 评分会推进到新的 `scheduleId`，旧周期不再补发经验，避免“提前刷一轮再领奖”。
- 新周期到期后正常结算 4 XP。
- 复习记录写入 `is_reward_eligible = 0`，便于统计提前复习行为。

---

## 7. 时间、时区与统计

1. 事件写入时固化三个值：`occurred_at`（epoch ms）、`tz`（IANA）、`local_date`（YYYY-MM-DD）。
2. `local_date` 用 `Intl.DateTimeFormat(tz)` 计算；WebView 不支持时回退到固定偏移。
3. 日统计、连续行动、热力图全部按 `local_date` 聚合，不按 UTC。
4. 用户修改时区：只影响此后写入的事件，历史不回算；设置页显示当前时区。
5. 多设备同一天：`task_count/review_count/xp_gained` 求和，`active_flag` 取 OR。
6. 事件排序统一用 `(occurred_at, event_id)`，避免时钟回拨造成顺序不稳。
7. 连续行动 = 从今天或昨天向前连续存在 `active_flag=1` 的天数；中断只停止计数，不扣任何东西。

统计查询示例：

```sql
SELECT local_date,
       SUM(CASE WHEN type = 'task_completed' THEN 1 ELSE 0 END) AS task_count,
       SUM(CASE WHEN source_type = 'review' THEN 1 ELSE 0 END) AS review_count,
       SUM(xp) AS xp_gained
FROM action_event
WHERE local_date >= ?
GROUP BY local_date;
```

---

## 8. 同步设计

### 8.1 为什么不用 CRDT

- 事件不可变、只追加，合并就是按 `event_id` 求并集。
- XP 是加法，重复事件由 `dedupe_key` 裁决。
- 记忆状态由复习记录确定性重算。
- 只有任务/卡片/牌组的编辑需要冲突策略，用 LWW 足够。

因此不需要引入 CRDT 或 OT，复杂度和排障成本都可控。

### 8.2 客户端同步状态

- `meta.device_id`：首次启动生成 ULID。
- `action_event.seq`：本设备单调递增，用于断点续传。
- `sync_state.cursor`：已应用的服务端变更序号。
- `outbox`：待推送事件与实体版本。

### 8.3 协议

**Push**

```http
POST /v1/sync/push
Authorization: Bearer <token>
Content-Type: application/json

{
  "deviceId": "01J...",
  "appVersion": "1.0.0",
  "batches": [
    { "kind": "event", "items": [ { ... } ] },
    { "kind": "entity", "items": [ { ... } ] }
  ]
}
```

```json
{
  "accepted": ["01J..."],
  "duplicates": ["01J..."],
  "superseded": [{ "eventId": "01J...", "reconcileEventId": "01J..." }],
  "nextPushSeq": 12043
}
```

- 单批 ≤ 500 条，整体 ≤ 5 MB，gzip。
- 首次上传按 `seq` 分批，服务端返回 `nextPushSeq` 供断点续传。

**Pull**

```http
GET /v1/sync/pull?cursor=0&limit=500
```

```json
{
  "changes": [
    { "serverSeq": 101, "kind": "event", "payload": { ... } },
    { "serverSeq": 102, "kind": "entity", "payload": { ... } },
    { "serverSeq": 103, "kind": "reconcile", "payload": { ... } }
  ],
  "nextCursor": 103,
  "hasMore": true
}
```

- 游标是服务端 `bigserial`，**不用时间戳**。
- 客户端严格按 `serverSeq` 升序应用，应用完一批再更新 `cursor`。
- 自己的事件会回传，靠 `event_id` 去重，不重复计数。

### 8.4 实体冲突

```text
remote.updated_at > local.updated_at            -> 应用远端
相等且 remote.updated_by > local.updated_by     -> 应用远端
否则                                             -> 保留本地，下次 push 覆盖
```

删除使用 `deleted_at` tombstone。远端 tombstone 优先于本地编辑：删除是明确意图，编辑是可能过期的内容。

字段级合并（例如两人同时改标题和备注）MVP 不做，P2 再评估。

### 8.5 首次登录合并

必须让用户选择，不允许静默处理：

| 本机 | 云端 | 处理 |
| --- | --- | --- |
| 有数据 | 空 | 全量上传，显示进度与可中断 |
| 空 | 有数据 | 全量拉取 |
| 有数据 | 有数据 | 默认「合并」：事件求并集 + 实体 LWW；同时提供「仅保留本机」和「用云端覆盖」 |

合并完成后展示摘要：事件数、去重数、最终等级、被覆盖的实体数。

### 8.6 同步 UI

- 设置页显示：任务 / 卡片 / 复习记录数量、数据库占用与上次备份时间（同步信息留到 P1 接入后再加）。
- 失败不阻塞任何本地功能，只显示可重试提示。
- 同步只在 Wi-Fi 或用户手动触发时进行，避免流量与耗电问题。

---

## 9. Java 后端

### 9.1 技术栈

- Java 21 + Spring Boot 3.x
- PostgreSQL 16（`jsonb`、部分唯一索引、`bigserial`）
- Flyway 管理表结构
- Spring Security + JWT（access 15 分钟，refresh 30 天，绑定设备）
- Argon2id 密码哈希

### 9.2 表结构

```sql
CREATE TABLE app_user (
  id            UUID PRIMARY KEY,
  email         TEXT UNIQUE,
  phone         TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

CREATE TABLE device (
  id          TEXT PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES app_user(id),
  name        TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sync_change (
  seq        BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL,
  kind       TEXT NOT NULL,        -- event | entity | reconcile
  payload    JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_change_user_seq ON sync_change(user_id, seq);

CREATE TABLE event (
  user_id          UUID NOT NULL,
  event_id         TEXT NOT NULL,
  dedupe_key       TEXT NOT NULL,
  xp               INTEGER NOT NULL,
  occurred_at      BIGINT NOT NULL,
  reverses_event_id TEXT,
  payload          JSONB NOT NULL,
  received_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
CREATE UNIQUE INDEX ux_event_active_reward
  ON event(user_id, dedupe_key)
  WHERE reverses_event_id IS NULL AND xp > 0;

CREATE TABLE entity_version (
  user_id     UUID NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  updated_at  BIGINT NOT NULL,
  updated_by  TEXT NOT NULL,
  deleted     BOOLEAN NOT NULL DEFAULT false,
  payload     JSONB NOT NULL,
  PRIMARY KEY (user_id, entity_type, entity_id, updated_at, updated_by)
);
```

`ux_event_active_reward` 是防重复的关键：同一 `dedupe_key` 只能存在一条未撤销的正 XP 事件。

### 9.3 服务端不做的事

- 不算等级、不算统计、不跑 FSRS。
- 不信任客户端传来的 `xp`：按 `type + difficulty` 用服务端常量表重算，不一致则拒绝并记录。
- 不自动修改客户端实体内容，只做版本裁决。

### 9.4 账号与隐私

- 注销：软删 `app_user.deleted_at`，立即禁止登录；30 天后由定时任务物理删除 `event/entity_version/sync_change/device`。
- 注销前提示先导出本地数据。
- 日志不记录任务标题、卡片正反面、复习内容；只记录 ID、计数、错误码。
- 请求体大小、单用户存储配额、push 频率都要有限制。

---

## 10. 像素视觉的工程落地

### 10.1 边框与面板

- 不用 `box-shadow: inset` 画像素边框。低端 Android WebView 在滚动容器里会明显掉帧。
- 用 24×24 的九宫格 PNG / 内联 SVG 作 `border-image`，`border-image-slice: 8 fill`，视觉一致、合成成本低。
- 面板层级最多两层，避免嵌套阴影叠加。
- **页面禁止横向滚动**：`page/body` 设 `overflow-x: hidden`；`input/textarea` 必须 `box-sizing: border-box`，避免 `width:100% + padding + border` 撑出宽度。

### 10.2 字体

- 中文：`"Microsoft YaHei", "PingFang SC", system-ui, sans-serif`。
- 英文/数字/12px 小字：Fusion Pixel 子集，只保留 Latin + 数字 + 常用标点，woff2 控制在 100 KB 内。
- `font-display: swap`，首屏不用等字体。
- 禁止 `text-shadow`、`-webkit-text-stroke`。

### 10.3 字号与缩放

- viewport 固定：`width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`。
- CSS 使用 `-webkit-text-size-adjust: 100%`。
- Android WebView 的 `textZoom` 会放大 px 字号，必须在目标机型上实测；若被放大，用 rem 基准 + 运行时校准。
- 支持系统字体放大时，优先保证按钮可达，不强行锁死所有字号。

### 10.4 安全区与手势

- 底部评分区：`padding-bottom: calc(12px + env(safe-area-inset-bottom))`。
- 复习页题面/答案独立滚动，评分区 `position: fixed`，不参与滚动。
- 滑动评分（P1）必须提供按钮替代，并避开系统返回手势边缘。

### 10.5 列表性能

- 卡片列表超过 200 条启用窗口化渲染（只挂载可视区 ±1 屏）。
- 不引入重型 UI 库；基础组件自己写，减少跨端差异和包体积。
- 热力图/趋势图用 Canvas 手绘，不引入 ECharts。

### 10.6 包体积预算

| 项 | 预算 |
| --- | ---: |
| WebView 壳 + JS | ≤ 8 MB |
| 字体子集 | ≤ 0.2 MB |
| 图标与像素素材 | ≤ 3 MB |
| 安装包总计 | ≤ 40 MB |

M3 阶段实测，超出先砍素材再砍字体。

---

## 11. 平台能力风险与验证清单

以下 6 项必须在 M0（第一周）各花半天到一天做技术验证，不要等到功能开发时才发现做不了。

| # | 风险 | 验证内容 | 失败预案 |
| --- | --- | --- | --- |
| 1 | `plus.sqlite` 事务与性能 | Android 10/13/15 上建表、WAL、10 万行插入与聚合查询、事务回滚 | 改用手写 `BEGIN IMMEDIATE` 队列；仍不行则评估原生插件 |
| 2 | iOS 本地定时通知 | 后台到点提醒、权限拒绝、时区变化 | 降级为「打开应用时提示今日到期」 |
| 3 | 导出/导入文件 | Android 系统「另存为」/ 文件选择器；H5 浏览器下载与文件选择 | iOS 用系统文档选择器插件 |
| 4 | 自定义字体 | App WebView 加载 woff2、首屏闪烁、字号缩放 | 数字改用 SVG 图标或位图数字 |
| 5 | WebView 字号缩放 | MIUI/EMUI 大字体模式下 12px 是否被放大 | rem 基准 + 校准系数 |
| 6 | 合规 | App 备案、隐私政策、权限说明、商店软著要求 | 提前准备材料，Android 先上架 |

---

## 12. 测试策略

### 12.1 领域层（Vitest，最快最多）

- `needXP` 与 `levelFromTotalXP`：AC-01、AC-05、Lv.99 边界、跨多级。
- 调度：三档评分在新卡/已有间隔/忘记重试下的 `dueAt`。
- 归约性质测试：
  - 同一事件应用两次，状态不变（幂等）。
  - 正事件 + 补偿事件，净 XP 为 0（可逆）。
  - 事件乱序应用，最终 `totalXP` 与 `level` 相同（可交换）。
  - 跨时区写入，`local_date` 符合预期。

### 12.2 数据层

- 内存 Repository 与 SQLite Repository 跑同一套测试。
- Node 端用 `better-sqlite3` 直接执行同一份 DDL，保证 SQL 语法与索引行为一致。
- 迁移策略：预发布阶段不做历史版本兼容，`user_version` 与 `SCHEMA_VERSION` 不一致时直接重建本地库（见 `data/sqlite/migrate.ts`）。

### 12.3 集成与端到端

- H5 用 Playwright 跑主流程：新增任务 → 完成 → 升级 → 撤销 → 重启恢复。
- App 真机矩阵：Android 10 / 13 / 15，iOS 17 / 18（iOS 阶段再补）。
- 故障注入：写库中途杀进程、重复点击、时钟回拨、切换时区、弱网同步中断。

### 12.4 同步一致性

- 双设备模拟器：A、B 各自离线操作，再依次同步，断言最终 XP/等级/到期时间一致。
- 同一 occurrence 双端完成，断言只计一次。
- 随机打乱 change feed 顺序（在允许范围内），断言收敛。

---

## 13. 里程碑

| 阶段 | 周期 | 交付 | 验收 |
| --- | --- | --- | --- |
| M0 技术验证 | 3–5 天 | 6 项风险验证、工程脚手架、`contracts/` 初版 | SQLite 10 万行可用；通知/导出有结论 |
| M1 数据与领域 | 2 周 | DDL、迁移、Repository、XP/等级/调度、事件归约 | AC-01、AC-02、AC-04、AC-05、AC-06 单测通过 |
| M2 核心界面 | 2–3 周 | 五个页面、像素组件、复习流程、导出导入 | AC-03、AC-07、AC-08、AC-09 手动验收通过 |
| M3 打磨与发布 | 1 周 | 性能、崩溃恢复、空状态、Android 内测包 | 真机矩阵通过，包体积达标 |
| M4 同步（P1） | 2 周 | Spring Boot、push/pull、首次合并、同步状态 UI | 双设备一致性测试通过 |

建议 M0 与 M1 期间不写任何页面，先把数据层和规则跑通。这个项目的返工成本 80% 会来自数据模型改动，不是 UI。

---

## 14. 对 PRD 的修订建议

| 位置 | 现状 | 建议 |
| --- | --- | --- |
| FR-SET-03 导出 | P1 | **提升为 P0**：本地优先下，导出是唯一的数据兜底 |
| 首次体验 | 未提备份 | 首次启动增加「数据只存在本机」说明与备份入口 |
| FR-SET-04 同步 | 只写「冲突处理」 | 补充：首次登录必须让用户选择合并方式 |
| AC-06 撤销 | 「再次完成不产生重复经验」 | 明确为「净额一次」：撤销写负数事件，重新完成写正数事件 |
| 12.2 一致性 | 「同一 eventId 幂等」 | 补充 `dedupeKey`：跨设备同一 occurrence/schedule 的裁决规则 |
| 17 风险 | 未列数据丢失 | 增加「卸载/换机导致本地数据丢失」及导出兜底 |

---

## 15. 待确认项

1. FSRS 已接入 `ts-fsrs` 6.x；后续是否开放自定义学习步长/最大间隔，待真机数据评估。
2. iOS 上线时点，是否与 Android 同步。
3. H5 是否作为正式分发渠道，还是仅调试。
4. 是否需要桌面端；若需要，优先考虑同一套 Web 代码而非再开一端。
5. 账号体系用邮箱、手机号还是第三方登录（影响后端与合规成本）。

---

## 16. M1 / M2 实现状态（2026-11-29）

已完成 `app/` 工程、数据层与全部核心页面（截至 2026-12-01）：

| 项 | 状态 |
| --- | --- |
| uni-app Vue3 + TS 工程 | 完成，H5 与 App 资源构建均通过 |
| 领域层（XP / 等级 / 调度 / 统计） | 完成，纯 TS，无 `uni` 依赖；默认 FSRS-6 调度，保留 mvp/v2 |
| SQLite schema v11 + 迁移 + 串行写队列 | 完成，含 v1→v11 迁移；v11 增加 FSRS 记忆参数；新库不再创建未使用的 `deck.new_card_daily_limit`、`review.level_before/level_after`，旧库保留空列但代码不再读写 |
| 任务完成 / 撤销补偿 | 完成，含负数事件与统计回退 |
| 复习记录 / 同周期 XP 幂等 / 提前复习 | 完成；技能系维度 XP 记录在 `action_event.deck_id` |
| 导出 / 合并导入 / 替换导入 | 完成（数据层 + 设置页入口：导出为文件、从文件导入） |
| H5 调试数据库 | 完成，`sql.js + localStorage`，已浏览器实测新增/完成/撤销/刷新持久化 |
| 冒险任务页 | 完成：折叠头图、标签筛选、未来分区、已完成档案、长按拖拽、完成/撤销、升级弹层；开启四象限后待完成区可切换为 2×2 面板；首页经验条已移除，Lv 标签在标题下，进度只在成长页 |
| 四象限面板 | 完成：QuadrantBoard 组件替换 sections 内容，只展示已开始（逾期/今天/无日期）的未完成任务，未来任务留在列表未来区；四区铺满并保留标签筛选，浅色标题栏，任务为白卡 + 圆形勾选 + 多行标题；点击标题栏聚焦单象限并改用 QuestTaskRow，再点标题返回 2×2；点击象限标题栏 + 打开 QuadrantAssignSheet，多选未分类任务批量移入；长按任务卡可拖到其他象限，拖动时目标象限高亮；象限内无新增按钮；内容多时区域内滚动；未分类任务只留在列表视图 |
| 任务编辑 / 删除 | 完成：独立新增/编辑页、三档难度、开始日期（重复任务为本期开始日，可多选周几/几号）、自定义日期范围（uv-calendars range，单月整版）、备注、标签、子步骤、提醒、重复、tombstone 删除；开启四象限后可选 q1-q4 或未分类 |
| 技能首页 | 完成：训练入口、技能系列表、长按拖拽、搜索、内置库入口、收藏夹入口 |
| 技能系详情 | 完成：统计、搜索筛选、章节折叠、卡片长按拖拽、卡片操作面板 |
| 章节管理 | 完成：独立页面、章节长按拖拽、改名/删除、卡片归属 |
| 内容编辑 | 完成：技能系内容编辑页、章节与卡片排序、跨章节移动 |
| 内置技能系 | 完成：目录与详情、稳定去重、副本、内容更新 |
| 卡片编辑 / 预览 | 完成：Markdown 编辑与预览、高亮/答案线/挖空/选择题工具条、图片（URL）与查看器 |
| 选卡 / 学习 | 完成：独立选卡页、按章节分组、全选、顺选/随机、加入学习卡池 |
| 复习页 | 完成：到期优先队列、技能系切换、评分固定底部、标记熟识、跳过、移出学习 |
| 底部导航 | 完成：自定义悬浮胶囊 `components/TabBar.vue`，全局 `stores/tabNav.ts` 管理滑动指示器 |
| 操作面板 | 完成：`components/pixel/ActionSheet.vue`，图标/纯文字两种样式，底部滑入滑出动画 |
| 本地提醒调度 | 完成：UTS 原生插件（Android AlarmManager/BroadcastReceiver/BOOT、iOS UNUserNotificationCenter）、精确取消、权限诊断；未完成真机全量验证 |
| 主题与字体 | 完成：羊皮卷 / 晴空两套主题；羊皮卷用 Fusion Pixel 子集，晴空用 Inter + Noto Sans SC 子集 |
| 学习计划设置 | 完成：每天新学上限、复习上限（自动/手动）、目标保留率 |
| 收藏夹 | 完成：跨技能系聚合、长按拖拽排序、取消收藏、卡片预览跳转 |
| 成长页 | 完成：真实等级、经验来源、30 天热力图、7 天 XP、技能掌握、到期统计 |
| 数据备份 | 完成：导出为文件（Android 系统「另存为」/ H5 下载）、从文件导入、合并幂等 |
| 测试 | 27 个文件、118 个用例全部通过 |
| 类型检查 | `tsc --noEmit` 通过 |
| App 端 `plus.sqlite` 真机验证 | 用户已确认基础流程通过；字体、通知、导出分享与异常场景仍建议按清单补测 |
| iOS 通知、导出分享、字体渲染 | **未做**，见 `docs/m0-device-verification.md` |
| FSRS 调度（P1） | 完成：`ts-fsrs` 6.x，目标保留率 0.85/0.90/0.95，关闭 fuzz；旧数据迁移时用当前间隔近似稳定性 |
| 云同步 M4（P1） | 未开始，仓库内没有 `server/` 与 `contracts/` |

已处理的工具链兼容点（后续不要改回去）：

1. uni-app 版本必须同时兼顾 HBuilderX 与云打包：HBuilderX 5.34 自带编译器 5.27，但**云打包服务只支持到 SDK 5.26**，因此项目锁定 `@dcloudio/* = 3.0.0-5020620260917001`（编译器 5.26）。不要升到 5.27/5.38，否则云打包会报“CLI 版本高于云端 SDK”。Vue3 固定 `vite@5.2.8`、`vue@3.4.21`；`pinia` 必须用 `2.1.7`，2.3.x 要求 Vue ≥3.5.11。
2. `node:sqlite` 不能直接 `import`，Vite 5 会剥掉 `node:` 前缀并解析失败；测试里用 `process.getBuiltinModule('node:sqlite')`。
3. App 端构建是 IIFE，**不能用动态 `import()` 做代码分割**；平台适配器必须静态引入，在函数内做运行时判断。
4. `manifest.json` 显式 `uniStatistics.enable = false`，避免本地优先产品默认上报统计。
5. H5 的 `sql.js` 适配器必须放在 `#ifdef H5` 条件编译内，**否则 App 包会把 688 KB wasm 打进去**；已实测 `app-service.js` 不含 `initSqlJs`。
6. App 基座的 JS 环境可能没有 `Intl`，时间层必须用 `typeof Intl` 守卫，并提供固定 UTC 偏移回退；否则 store 初始化会直接抛错，页面渲染再报 `character.level` undefined。
7. App 端使用 `plus.sqlite` 必须在 `manifest.json` 的 `app-plus.modules` 中启用 `SQLite`，并使用自定义基座或云打包；标准基座可能不包含该模块。
8. 本地提醒使用 `src/uni_modules/listdungeon-notify` UTS 原生插件（Kotlin/Swift 混编）：Android `AlarmManager + BroadcastReceiver + BOOT_COMPLETED`，iOS `UNUserNotificationCenter`，支持按 taskId 精确取消。**不再使用 `uni.createPushMessage` 兜底**（基座未打包 Push 时会弹模块缺失提示）。UTS 插件需要 HBuilderX 4.25+、自定义基座和 `@dcloudio/uni-uts-v1` 编译器；Android 12+ 需要「闹钟和提醒」特殊权限，Android 13+ 需要 `POST_NOTIFICATIONS`。

下一阶段待办：

1. 按 `docs/m0-device-verification.md` 补测原生通知、文件分享、字体与 Markdown 渲染。
2. 卡片编辑器支持光标处插入与本地图片。
3. P1：云同步、等级称号。
