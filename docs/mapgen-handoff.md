# 像素地图生成器 · 交接文档

> 记录 2026-12-01 / 12-02 两天从零搭 `tools/mapgen/` 的全过程：目标、架构、参数、踩过的坑、下一步。
> 新人接手请先读第 8 节的「操作规范」，那里是最容易重复犯错的地方。

---

## 1. 这是什么

给 ListDungeon 生成游戏风格的像素地图，**不是图表**。

- 世界图：一门技能系 = 一座岛，多座岛撒在一片海上，缩放 1x/2x/3x 查看
- 单图：一门技能系的完整大陆，176×320~400，2x 显示
- 昼夜：黎明/白天/黄昏/夜晚四档调色，工作台里是连续滑块

进度不是色块，而是长在地形上：

| 掌握度 tier | 地图上 |
| --- | --- |
| 0 | 迷雾（斜纹 + 压暗） |
| 1 | 一面旗 |
| 2 | 营地帐篷 |
| 3 | 两间屋（有地名） |
| 4 | 有井的镇（有地名） |
| 5 | 城堡 + 旗（有地名） |

tier 来自 `memory_state.last_interval_days` 的 6 档分桶，和 `growthService` 里已有的口径一致。

---

## 2. 目录与职责

```
tools/mapgen/
  gen.mjs        主生成器（地形/水系/山/建筑/标注/世界图/昼夜）
  studio.mjs     地图工作台服务（按参数出图 + 静态页）
  png.mjs        PNG 编码 + 最近邻放大
  pngdecode.mjs  PNG 解码（RGB/RGBA/索引色 1-8bit，非隔行）
  dotown.mjs     下载 DOTOWN 素材并还原成 1x（暂未用于任何视图）
  preview.html   三条路线的单图对照
  world.html     世界图，可缩放拖动
  times.html     昼夜四宫格
  studio.html    地图工作台，按钮调参 + 昼夜滑块
  sample-data.json   单图示例数据
  sample-world.json  世界图示例数据（7 门课，含 16 章高等级示例）
  out/           生成产物（gitignore）
  assets/
    FusionPixel.woff2   预览用像素字体（已入库，OFL）
    dotown/             DOTOWN 原始放大图（gitignore，不可分发）
    dotown-1x/          还原后的 1x 图（gitignore）
```

产物全部可重跑，`out/` 已 gitignore。

---

## 3. 生成管线（gen.mjs）

顺序不能乱：

```
buildTerrain(seed)     → height[]、moist[]、mount 的内陆掩码
computeWater()         → lake[]、fillLevel[]、coastDist[]
buildMountains(seed)   → mount[]（覆盖掉上面的内陆掩码）
paintTerrain(seed,maxV)→ idx[]（生物群系上色）
carveRivers(seed,n,maxV) → 河流 + connectLakes()
scatter(seed,maxV)     → 山体精灵、树
placeAuto / placeByRoute → 章节落点
drawRoad → drawBuilding → fogRegions（写 owner 区域归属）→ growOwner（补贴图外沿）
layoutLabels           → 地名坐标
render(theme)          → RGBA
applyTime(rgba, ...)   → 昼夜
```

`runIsland()` 是世界图里的封装：建地形 → 检查陆地占比（26%–56%，不合格换 seed 重来，最多 5 次）→ 复建一次 → 河流/植被/章节/迷雾。

### 3.1 地形：域扭曲 + 边缘收口

```js
wx = (fbm(nx*3.2, ny*3.2, seed+11) - 0.5) * 0.55
px = nx + wx                       // 域扭曲，海岸线才会碎
base = fbm(px*2.6, py*2.6, seed+13, 5)
edge = max(|px-0.5|, |py-0.5|)*2 + 噪声*0.62
env  = 1 - edge^2.6
h    = (base - 0.5) * 1.9 * env - 0.07
```

- **不要用径向衰减**（`h = 噪声 - 距离²`）。数学上它必然产生「中间高、外面一圈」的土豆，seed 怎么换都一样。
- 边缘用**带噪声的斜坡**压回海里（26px），否则陆地会被画布切成直边。
- `maxV` 取陆地高度的 **p98**，不是最大值，否则阈值全被个别尖顶拉偏。

### 3.2 山脉：显式骨架，不是脊状噪声

```js
主脉：随机挑两个相距 > 0.45W 的陆地点，连成带摆动的路径
支脉：从主脉 t∈[0.28,0.72] 处岔出 1–2 条，长度是主脉的 24%–46%
笔刷：v = (1 - d/r)^1.7，两端收窄；乘以内陆掩码
```

- **不要用 `1-|2n-1|` 脊状噪声**：它的等高线是闭合圈，山脉会长成绕着岛中心的护城河。试过，更糟。
- 小岛（世界图 160px）自动降到 1 条主脉、半径 3.4；大图 3 条、半径 5.5–7.7。
- **主峰**：每条主脉在 t≈0.3–0.68 记录一个峰点（`peaks[]`），同时用 `peak[]` 笔刷压出局部峰包；峰点画 21px 大山 + 4 行雪帽，峰点周围地形也铺雪。
- **山脊**：`mount > 0.34` 的岩带，15px（`mount>0.58`）/13px（`>0.34`）岩体，不带雪。
- **山麓**：`mount 0.1–0.34` 用丘陵色 + Bayer 抖动过渡到草地/森林，撒 7px 岩块。
- 雪只跟 `peak[]` 走，山脊不会变成一条白带。
- 山体有独立占位块（`blocked[]`），山与山不重叠；山体精灵有左侧受光、右侧阴影、锯齿边、岩面颗粒和打散的雪帽。
- 精灵比例：树 7×8、小屋 9×9、城堡 14×18、山麓 7 / 山脊 13–15 / 主峰 21；房子明显小于山，城堡和树的宽度比约为 2 倍。
- 建筑放置：允许互相重叠；tier3 三间小屋 + 谷仓、tier4 大屋 + 4 间小屋 + 两层楼 + 小店 + 井 + 摊位、tier5 城堡 + 7 间小屋 + 礼拜堂 + 瞭望塔 + 风车 + 小店 + 摊位。每栋只要求底座落在陆地上，避免漂在水上。
- 建筑风格：红瓦 / 棕瓦 / 石板瓦小屋、两层小楼、遮阳篷小店、集市摊位、谷仓、尖顶礼拜堂、石制瞭望塔、风车。
- 岛屿高度上限 250；`sample-world.json` 的「高等数学」16 章全 4–5 级，用来展示密集的大城市。

### 3.3 水系：河 + 湖 + 出口

- 河从 `0.7 × maxV` 处发源，沿最陡方向下切，遇到海或湖停下
- **优先洪水**（priority flood，最小堆）从海面灌入，`fillLevel - height > 0.035` 的内陆洼地成湖
- 面积 < 22 格的水坑丢弃
- `connectLakes()`：每个湖取 `fillLevel` 最低的格子作为溢出口，从那里再切一条河到海

这样才是「山 → 河 → 湖 → 河 → 海」一条链。

### 3.4 气候：温度 × 湿度

```
lat = 1 - |y/H - 0.5| * 1.92          // 赤道 1，两极 0
m   = 噪声(扭曲坐标) + max(0, 0.24 - coastDist*0.018)   // 离海越近越湿
```

| 条件 | 类型 |
| --- | --- |
| lat < 0.1 | 冰盖 |
| lat < 0.19 | 苔原/冰 |
| lat < 0.31 | 针叶林 |
| m < 0.29 且 lat > 0.45 | 沙漠 |
| m < 0.41 且 lat > 0.55 | 稀树草原 |
| m > 0.66 且 lat > 0.72 | 热带雨林 |
| m > 0.58 | 森林 |
| 其余 | 草地 |

**沙漠看干湿，不看纬度**。之前按纬度切，出来是一条横贯全图的沙带，很假。

### 3.5 世界图：Bridson 泊松盘 + 错位选点

- **画布高度按面积反推**：`WH = Σ(160 × h) / (可用宽度 × fill) + 2 × pad`，fill 由排布档位决定（舒展 0.55 / 标准 0.68 / 紧密 0.95）
- 用 **Bridson 泊松盘**在画布内生成点云（最小间距 `candDist ≈ k × 最小半径 / 2`），保证蓝噪声、不抱团
- 从点云里选岛：评分 = 离已选点最远 + 行高错位奖励，然后在候选里随机挑并回溯；四角不再固定先占，所以同一套数据换 seed 会得到不同的散点布局
- 岛与岛约束是 `d ≥ k × (r_i + r_j)`，k 小一点（紧密）就允许轻微交叠，连成半岛
- 放完按包围盒重新居中、裁掉多余空海；画布宽 356 时，160px 宽的岛最多 2 列，这是宽度决定的硬约束
- 技能系名字直接压在岛中央，**不做避让、不加引线**（用户明确要求）
- 海面：长条波纹（密度 0.45%）+ 极少量暗涌 + 零散礁石

### 3.6 昼夜

`applyTime()` 在 RGBA 上做乘加调色 + 从上往下的天光衰减；夜里在 `lamps[]`（tier≥3 的建筑位置）补暖色光晕。

| 档 | 效果 |
| --- | --- |
| dawn | 冷蓝紫，天光从上方压 |
| day | 原色 |
| dusk | 暖橙，天光更重 |
| night | 压蓝压暗 + 点灯 |

---

## 4. 地图工作台（studio.mjs / studio.html）

城市视图（town.mjs / town.html）已删除；现在要调地图就用工作台。

```bash
node tools/mapgen/studio.mjs
# http://localhost:4173
```

- 桌面布局，不做移动端适配；左边画布，右边按钮
- 视图：世界图 / 单图；主题：SNES / 纸面 / 霓虹
- 山脉、河流、湖泊各分 无 / 少 / 标准 / 多
- 世界图排布：舒展 / 标准 / 紧密（改泊松盘间距和画布高度）
- 掌握度：原样 / 全部章节 / 单个技能系，0–5 级滑块即时重算，能看到建筑等级、迷雾和区域变化
- 种子：换一张；同一 seed 结果固定
- 时间滑块 0–3：黎明 → 白天 → 黄昏 → 夜晚，连续插值
- 缩放 1×–4× / 适应，滚轮缩放、拖动平移，导出 PNG
- 点击章节名 → 框出这一章的所有领地（允许一章多岛）；点击技能系牌匾 → 整座岛外框，并把岛内各章节的领地一起描出来；再点一次或点海面取消

服务端 `GET /api/map?mode=&theme=&seed=&ridges=&rivers=&lakes=&chapters=&pack=&mast=&scope=`：

- `gen.mjs` 新增 `generateWorld()` / `generateContinent()`，返回 1x 底色 RGBA + `labels` + `lamps` + `owner` 区域归属
- 结果按参数缓存 10 份；换昼夜、缩放都不重新生成
- `TIMES` 表随响应返回，前端逐像素做乘加调色 + 天光压顶 + 夜里点灯，和 `applyTime()` 同一套公式（连续插值）
- `owner` 区域归属另编成一张 `regions` PNG（R=低字节、G=高字节、0=海），点击地名时前端解码并画边框
- `mast=0..5` 覆盖掌握度，`scope=技能系名` 只改这一门（不传 = 全部章节，`mast` 不传 = 原样）

可调参数集中在 `gen.mjs` 顶部的 `DEFAULTS`；地形函数都读 `OPTIONS`，默认值和原来一致，CLI 输出不受影响。

---

## 5. 数据契约

`out/labels.js`：

```js
window.MAPS = {
  world: { w: 356, h, deck: 'world', labels: [
    { text: '操作系统', x, y, w, h, tx, ty, tier: 9, kind: 'deck', regions: [1,2,3] },
    { text: '内存管理', x, y, w, h, tx, ty, tier: 4, region: 3 },
  ]},
  auto: { ... },
};
```

- `x/y/w/h` 是地名字框，**地图像素坐标**；显示时乘以缩放倍数（推荐 2x）
- `tx/ty` 是建筑位置（画标记点用）
- 每字按 **6px** 估算宽度（2x 显示时是 12px 字）
- 只有 `tier ≥ 3` 的章节才标名
- 工作台会额外显示未掌握章节（`allLabels`），字色变暗；`labels.js` / App 仍然是 tier≥3 才标
- 区域之外的淡蓝海面、湖水和礁石不属于任何章节
- `region` 是章节区域 id（世界图里按岛累加）；`regions` 是技能系牌匾覆盖的所有章节区域 id
- 领地按「像素离哪个章节种子最近」分配，**不管连通性**：离岸小岛会归给最近的章节，所以一个 region 可能由几块陆地组成；工作台会把这些连通块全部框出来，允许一章多岛；点技能系牌匾时再按 owner 画出岛内章节分界
- 区域划分和迷雾同一个函数：`fogRegions()` 里「最近的章节种子 + 噪声扰动」。迷雾用大噪声（边界更碎），领地用小噪声（每块更紧凑、能包住自己的地名）
- 地名优先摆在自己的领地里：在领地内部铺候选位置，优先离对应建筑近、不压建筑、不和其他地名重叠；领地比地名还窄时（比如海岸细条），以领地中心为主，允许文字略微越界

输入：

```json
{ "name": "操作系统", "seed": 20261201,
  "chapters": [{ "name": "内存管理", "tier": 4 }] }
```

世界图输入是 `{ "decks": [ 同上, ... ] }`。

---

## 6. 参数速查（改哪里）

| 想改什么 | 改哪里 |
| --- | --- |
| 大陆形状/海岸线 | `buildTerrain` 的 `base` 频率、`warp` 幅度、`env` 指数 |
| 陆地占比 | `DEFAULTS.seaOffset`（默认 -0.07）；或 `runIsland` 的 26%–56% 闸门 |
| 山多山少 | `DEFAULTS.ridgeScale`、`buildMountains` 的 `mains`、`radius`、`inland` 阈值 |
| 山的样子 | `paintTerrain` 的 `mt > 0.34 / 0.16`、`drawMountain` 的 `rows` |
| 沙漠范围 | `paintTerrain` 里 `m < 0.29` |
| 湖的大小 | `DEFAULTS.lakeDepth` / `lakeMin`（`computeWater`） |
| 河的数量 | `DEFAULTS.riverCount`，或 `carveRivers(seed, count, maxV)` 的 count |
| 岛的位置 | `poissonIslands` 的 `PACKING`（k / fill）、`ISLAND_W`、`bridsonPoints` 的候选间距 |
| 海面密度 | `paintSea` 的 `> 0.9955` / `< 0.0006` / `0.9988` |
| 昼夜色调 | `TIMES` 表 |
| 工作台按钮档位 | `studio.mjs` 的 `RIDGES` / `RIVERS` / `LAKES` |
| 工作台生成缓存 | `studio.mjs` 的 `CACHE_MAX` |

调参口诀：**先打印覆盖率再调阈值**。比如山的占比，加一行统计 `mount > t` 的百分比，比肉眼猜快十倍。

---

## 7. 踩过的坑（重要）

### 7.1 PowerShell 写文件会毁掉 UTF-8 中文 ⚠️

`Get-Content -Raw` + `Set-Content` 会按 ANSI 解码再写回，中文变成替换字符（U+FFFD），**并且吃掉换行**，把两行合成一行。这次坏了两次，一次修了 26 处。

**规范：改文件只用 `edit` / `write` 工具，或用 Node 脚本。绝不用 PowerShell 的 Set-Content / Out-File 改源码。**

如果已经坏了：
- `node -e "…"` 读成 utf8，找出含 `\uFFFD` 的行
- 用行号 + 上下文重建（坏行通常只剩半个字符）
- 修完必须 `node --check` + 统计 `\uFFFD` 数量

### 7.2 地形

- 径向衰减 = 土豆，换 seed 也没用
- 脊状噪声的等高线是闭合圈 → 山脉像护城河
- `maxV` 用最大值会让阈值失真，用 p98
- 山的「地面色」和「山体精灵」是两套判定，改了阈值要一起看

### 7.3 渲染

- 山体精灵的占位判定曾经写成「附近有 ROCK_D/SNOW 就跳过」，结果整片山都是岩色，一个精灵都画不出来。应该判 `occupied[]`
- 水面的「浅色波纹」密度一开始设 2.2%，整片海像雪花屏，降到 0.45% 才像水
- 岛屿贴画布边缘会被切成直边，必须用带噪声的斜坡收口
- `labels` 的坐标是 1x，显示要乘缩放；字号固定 12px，不要跟着缩放，否则放大后字会变成巨幅标题

### 7.4 DOTOWN 素材

- 站点给的是 **30–60 倍放大图**，必须还原到 1x 再用
- 1x 只有 20–26px，但用的是 3–4px 的「粗点」，**放在 176px 的世界图上就是一块色块**，认不出是人
- 它适合 60–100px 展示，不适合世界图；原来用它做的城镇视图已删除，`dotown.mjs` / `pngdecode.mjs` 作为素材工具保留，目前没有视图引用
- 条款：免费商用、不用署名，但**禁止再分发素材本身**，也禁止当作生成器素材。所以素材只放本地，`.gitignore` 挡住

### 7.5 浏览器预览

- 预览页在 `tools/mapgen/`，**不能引用父目录**的字体/图片（浏览器限制），需要把资源复制进来
- 截图用 `browser.tabs.open({path})` + `screenshot({fullPage:true})`；页面比视口高时必须 fullPage
- 中文像素字体要确认 `document.fonts.check(...)` 为 true，否则会静默回退成系统字

---

## 8. 操作规范（接手先看这节）

1. **改代码**：只用 `edit` / `write`，不要用 PowerShell 改源码
2. **改完必跑**：
   ```bash
   node --check tools/mapgen/gen.mjs
   node --check tools/mapgen/studio.mjs
   node tools/mapgen/gen.mjs
   node tools/mapgen/gen.mjs --world=tools/mapgen/sample-world.json
   ```
3. **看效果**：打开 `world.html` / `times.html` / `studio.html`；工作台的交互（滑块、按钮、缩放）用 `node tools/mapgen/studio.mjs` 起服务后截图确认，不要只看代码
4. **看生成图**：`out/*@3x.png`（单图）、`out/world-*@2x.png`（世界图）
5. **改地形前**先打印覆盖率（陆地占比、山占比），再调阈值
6. **提交**：`out/` 和 `assets/dotown*` 不入库；`prototype/` 已被 gitignore
7. **动效**（波纹、粒子、雾）要先出 GIF 给用户确认，再进代码
8. **工作台改参数**：改 `DEFAULTS` / `studio.mjs` 的档位表；不要在页面里写死数值，UI 只传档位

---

## 9. 已知问题

- 世界图 23 座岛左右时，布局回溯会慢一些（实测约 7s，含地形生成；studio 有缓存）
- 湖泊出口用最陡下降，偶尔会横切一小段陆地，不是真排水路径
- 主峰只有峰点、没有山口/垭口语义；山峰和章节建筑可能落在一起
- 工作台每次换参数都会重排章节落点（同一 seed 下地形固定，建筑/道路会随章节数、湖泊/河流变化）

## 10. 下一步建议（按性价比）

1. **接进 App**：`labels.js` 已经是前端可直接消费的结构，地图页只需 `image-rendering: pixelated` + 绝对定位文字
