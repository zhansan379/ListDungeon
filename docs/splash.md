# App 启动图（splash）

App 启动时看到的「卷轴徽标 + ListDungeon」是 uni-app 的原生启动图，不是页面。它由 Android/iOS 在 WebView 渲染首页之前显示，`src/platform/warmPages.ts` 利用它遮住启动时预热 tab 页的过程。

## 当前配置

启动图的「关闭策略」和「图片」在 `app/src/manifest.json` 里分开放，两个位置缺一不可：

```json
"app-plus": {
  "splashscreen": {
    "alwaysShowBeforeRender": false,
    "waiting": false,
    "autoclose": false,
    "delay": 0
  },
  "distribute": {
    "splashscreen": {
      "androidStyle": "default",
      "android": {
        "hdpi": "static/splash/paper/480x762.9.png",
        "xhdpi": "static/splash/paper/720x1242.9.png",
        "xxhdpi": "static/splash/paper/1080x1882.9.png",
        "xxxhdpi": "static/splash/paper/1440x2560.9.png"
      }
    }
  }
}
```

- **图片必须写在 `app-plus.distribute.splashscreen`**：uni 编译后它落在 `plus.distribute.splashscreen`，这才是 HBuilderX 打包（云打包 / 安心打包）读取的位置（见 HBuilderX `plugins/app-safe-pack/makeapp.js`）。写在 `app-plus.splashscreen.android` 会被编译到 `plus.splashscreen.android`，打包时被忽略，最后回退成默认的「图标 + 名称」启动界面。
- `alwaysShowBeforeRender: false` + `autoclose: false`：启动图不自动关，由 `closeSplash()` 在预热完成后调用 `plus.navigator.closeSplashscreen()` 关闭（`SPLASH_MAX_MS` 6 秒兜底）。不要只改 `autoclose`，否则启动时会看到连续切页。
- `waiting: false`：不显示 uni 的等待动画（转圈），保持静态品牌图。
- iOS 未配置启动图，仍使用 uni 的「通用启动界面」（storyboard，图标 + 名称，自动适配）。

## 图片

- 位置：`app/src/static/splash/<theme>/<宽>x<高>.9.png`
- 主题：`paper`（羊皮卷米白，当前使用）、`sky`（晴空白）
- 生成：`python tools/build-splash.py`（`--theme sky` 生成晴空版）

脚本用 App 图标的卷轴图形 + Fusion Pixel 像素字体渲染，输出四种密度。普通 png 会被 Android 拉伸（宽高比不同的机型会把徽标拉成椭圆），因此 manifest 使用 `.9.png`：只在四周留白标记可拉伸，徽标和文字保持原比例。

`.9.png` 约定（DCloud 要求）：只支持 Android 自定义启动图；内容区不能含透明像素；下边、右边黑边拉满，否则部分机型边缘会出现灰块。

## 注意事项

- 启动图在打包时打进安装包，改完必须 `npm run build:app` 并重新云打包/重做基座，热更新与重新运行都不生效。
- **HBuilderX 打开的是 `app` 这个 CLI 项目**，云打包校验 `app-plus.distribute.splashscreen.android.*` 时按【项目根】解析路径，所以 `static/splash/...` 必须同时存在于 `app/static/splash/`。`scripts/sync-icons.mjs` 会在 `npm run build:app` / `dev:app` 前把图标和启动图从 `src/static` 同步到项目根 `static/`；如果刚改过图片，先跑一次构建再打包。
- 构建后检查 `dist/build/app/manifest.json` 的 `plus.distribute.splashscreen.android` 是否存在、路径是否指向 `static/splash/...`；缺失说明源配置位置写错了。
- 用「自定义调试基座」运行时，启动图是打进基座的，需要重新制作基座才会更新。
- 手工改了图片后要确认 `dist/build/app/static/splash/` 下的文件与 `src` 一致（构建是原样拷贝）。
- 切换主题时同步修改 manifest 里的图片路径。
- 不要在 HBuilderX 的可视化 manifest 里保存启动图配置：HBuilderX 会重写整个 manifest，可能把 `autoclose` 恢复成 `true`（启动时会暴露 tab 预热）并改写图片路径。需要改配置时直接编辑 `src/manifest.json` 后重新构建。
