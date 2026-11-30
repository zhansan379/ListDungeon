<script setup lang="ts">
import { onLaunch, onShow } from '@dcloudio/uni-app';
import { getDeviceTimeZone } from '@/domain/time';
import { getDatabase } from '@/platform/db';
import {
  handleReminderClick,
  initReminderChannel,
  syncReminders,
} from '@/platform/reminder';

function currentPlus(): { sqlite?: unknown; push?: any; android?: any } | undefined {
  return (globalThis as { plus?: { sqlite?: unknown; push?: any; android?: any } })
    .plus;
}

function startReminderSync(): void {
  void getDatabase()
    .then((db) => syncReminders(db))
    .catch((error) => {
      console.warn('[ListDungeon] 本地提醒排程失败', error);
    });
}

/** 兼容旧的 uni.createPushMessage 点击事件；原生插件的点击走 intent。 */
function setupPushClick(): void {
  const push = currentPlus()?.push;
  if (!push) return;
  try {
    push.addEventListener('click', (message: any) => {
      handleReminderClick(message?.payload);
    });
  } catch {
    // 推送模块不可用时忽略
  }
}

/**
 * 原生通知点击后，Android 会把 taskId 放进启动 intent。
 * 读出后立刻清理，避免每次前后台切换重复跳转。
 */
function consumeNativeReminderIntent(): void {
  const plus = currentPlus();
  if (!plus?.android) return;
  try {
    const activity = plus.android.runtimeMainActivity();
    const intent = activity?.getIntent?.();
    const taskId = intent?.getStringExtra?.('taskId');
    if (typeof taskId !== 'string' || !taskId) return;
    intent.removeExtra?.('taskId');
    handleReminderClick({ taskId });
  } catch {
    // 原生 intent 不可用时忽略
  }
}

function appReady(): void {
  initReminderChannel();
  setupPushClick();
  startReminderSync();
  setTimeout(consumeNativeReminderIntent, 600);
}

onLaunch(() => {
  const plus = currentPlus();
  console.log('[ListDungeon] launch', {
    plus: Boolean(plus),
    sqlite: Boolean(plus?.sqlite),
    intl: typeof Intl,
    tz: getDeviceTimeZone(),
  });

  // App 端不依赖 Push 模块：原生提醒插件可用即可
  if (plus) {
    appReady();
    return;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('plusready', () => appReady(), { once: true });
  }

  // H5：浏览器通知只在页面打开时生效
  if (typeof Notification !== 'undefined') {
    startReminderSync();
  }
});

onShow(() => {
  if (currentPlus()) {
    startReminderSync();
    setTimeout(consumeNativeReminderIntent, 300);
    return;
  }
  if (typeof Notification !== 'undefined') {
    startReminderSync();
  }
});
</script>

<style>
page {
  background-color: #f5f0e6;
  color: #3b3a36;
  font-family: 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif;
  overflow-x: hidden;
}

html,
body {
  overflow-x: hidden;
}

view,
text {
  box-sizing: border-box;
}

input,
textarea,
button {
  box-sizing: border-box;
}

.ld-page {
  min-height: 100vh;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 52px 16px 28px;
  background-color: #f5f0e6;
}

.ld-eyebrow {
  font-size: 11px;
  letter-spacing: 2px;
  color: #8a8175;
}

.ld-title {
  display: block;
  margin-top: 6px;
  font-size: 28px;
  font-weight: 700;
  color: #3b3a36;
}

.ld-sub {
  display: block;
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.6;
  color: #6f6a60;
}

.ld-panel {
  margin-top: 18px;
  padding: 16px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.ld-panel-title {
  display: block;
  margin-bottom: 10px;
  font-size: 15px;
  font-weight: 700;
  color: #3b3a36;
}

.ld-row {
  padding: 9px 0;
  border-top: 1px dashed #d8cfc0;
}

.ld-row:first-of-type {
  border-top: none;
}

.ld-index {
  font-size: 11px;
  color: #a65d4e;
  margin-right: 10px;
}

.ld-row-text {
  font-size: 13px;
  line-height: 1.55;
  color: #4a463f;
}

.ld-footer {
  margin-top: 24px;
  text-align: center;
  font-size: 11px;
  letter-spacing: 1px;
  color: #8a8175;
}

.ld-action {
  margin-top: 18px;
  padding: 12px 0;
  text-align: center;
  background-color: #6b7f63;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #4f6149,
    inset 2px 2px 0 #8fa585;
}

.ld-action-text {
  font-size: 14px;
  font-weight: 700;
  color: #fbf7ed;
  letter-spacing: 1px;
}

.ld-bar {
  height: 12px;
  margin-top: 10px;
  background-color: #e3dccd;
  border: 2px solid #3b3a36;
}

.ld-bar-fill {
  height: 100%;
  background-color: #6b7f63;
}
</style>
