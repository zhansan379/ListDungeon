# 小林coding 面试题闪卡

把 [面试八股题](https://xiaolincoding.com/interview/) 整站抓成本地闪卡：23 个问答页、1657 题。题目取页面标题（h3，没有 h3 的页面取 h2），答案取正文，保留代码块、列表、引用和配图链接。

`test_dev.html`（测试开发导读）和 `win.html`（后端进阶路线）没有问答，已跳过。

## 目录

| 路径 | 说明 |
| --- | --- |
| `xiaolin-interview/<slug>.json` | 每个页面一个导入包（牌组 + 章节 + 卡片 + 记忆状态） |
| `xiaolin-interview/<slug>.md` | 同内容的 Markdown，直接阅读或再加工 |
| `xiaolin-interview/README.md` | 牌组索引表（章节数、卡片数） |
| `app/src/static/builtin/xiaolin-decks.json` | 内置牌组数据（生成物），运行时按需读取，App 里一键添加，不占导入步骤 |

## 牌组

| 分类 | 牌组 |
| --- | --- |
| Java | Java基础 79、Java集合 69、Java并发 73、JVM 60、Spring 84 |
| C++ / Go / Python | C++ 112、Golang 113、Python 118 |
| 数据库 | MySQL 115、Redis 69 |
| 计算机基础 | 计算机网络 96、操作系统 75、数据结构与算法 53 |
| 架构 | 消息队列 53、分布式 34、系统设计 19 |
| 工具 | Linux 21、Git 24、Docker 22 |
| 测试 | 业务测试 148、Python 自动化 60、Java 自动化 60、性能测试 100 |

## 内置牌组（推荐）

技能 → 内置技能系 → 分类「面试」→ 选牌组 → 添加。

- 添加时按章节自动建分支（系统设计 / Linux / Git / Docker 这几页没有章节，卡片直接平铺）。
- 卡片默认**不在**学习卡池：在技能系的学习页按章节勾选，加入学习不限额，每天真正学几张新卡由「每天新学上限」控制（未学完顺延，不叠加）。
- 已添加过的牌组按名称识别，重复点添加不会建第二个。

## 导入（备份包方式）

1. 打开 ListDungeon → 我的 → 数据备份。
2. 把 JSON 全文复制到剪贴板后点「从剪贴板导入」，或点「粘贴导入」手动粘贴。
3. 选择合并导入。一个页面的包对应一个技能系，章节自动建好。

## 注意

- 答案按 Markdown 渲染，支持代码块、列表、加粗；配图走原始 CDN 链接，离线时图片不显示。
- 卡片 id 由「牌组 + 章节 + 题目」哈希得到，重复导入同一个文件不会产生重复卡片。
- 部分答案较长（最长约 5.7k 字），适合先过一遍再在卡片编辑页精简成自己的话。
- 内容版权归小林coding，整段正文打包进 App 发布前请确认授权范围。

## 重新生成

```bash
# 整站：刷新 flashcards/xiaolin-interview/ 与内置牌组数据
node tools/build-xiaolin-interview-decks.mjs

# 单页：只生成 flashcards/xiaolin-<slug>.json / .md / 分章包
node tools/build-xiaolin-flashcards.mjs https://xiaolincoding.com/interview/redis.html "Redis 面试题"

# 校验导入包（卡片数、主键冲突、空答案）
node tools/check-flashcard-bundle.mjs flashcards/xiaolin-interview/mysql.json
```
