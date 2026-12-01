<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app';
import { onMounted, reactive, ref } from 'vue';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useSettingsStore } from '@/stores/settings';
import { THEME_OPTIONS } from '@/stores/theme';
import { useTabNavStore } from '@/stores/tabNav';
import {
  openExactAlarmSettings,
  openNotificationSettings,
  probeNativeReminder,
  scheduleTestReminder,
} from '@/platform/reminder';
import {
  exportBundle,
  importBundle,
  parseBundle,
  serializeBundle,
} from '@/data/transfer/exportImport';
import { makeCommandContext } from '@/platform/appContext';
import {
  exportBackupFile,
  makeBackupFilename,
  markBackupExported,
  pickBackupFile,
  readLastBackupAt,
} from '@/platform/backup';
import { getDatabase, getDatabaseBytes } from '@/platform/db';
import { confirmModal } from '@/utils/confirm';
import { messageOf } from '@/utils/error';

const busy = ref<'' | 'export' | 'import'>('');
const dataMessage = ref('');
const dataError = ref('');
const reminderNotice = ref('');
const showReminderHelp = ref(false);
const reminderNeedsPermission = ref(false);
const reminderNeedsExactAlarm = ref(false);

const stats = reactive({ task: 0, card: 0, review: 0 });
const sizeText = ref('—');
const lastBackupText = ref('—');

const onApp = typeof (globalThis as { plus?: unknown }).plus !== 'undefined';

const settingsStore = useSettingsStore();
const theme = usePageTheme();
const tabNav = useTabNavStore();
const themeOptions = THEME_OPTIONS;
const {
  settings,
  error: settingsError,
  savedHint,
} = storeToRefs(settingsStore);

const retentionOptions = [
  { value: 0.85, label: '0.85 轻松' },
  { value: 0.9, label: '0.90 均衡' },
  { value: 0.95, label: '0.95 稳固' },
];

function adjustDailyLimit(delta: number): void {
  void settingsStore.setDailyNewLimit(settings.value.dailyNewLimit + delta);
}

function adjustRound(delta: number): void {
  void settingsStore.setReviewRoundLimit(
    settings.value.reviewRoundLimit + delta,
  );
}

function setRetention(value: number): void {
  void settingsStore.setTargetRetention(value);
}

async function testLocalReminder(): Promise<void> {
  const result = await scheduleTestReminder();
  reminderNotice.value = result.message;
  reminderNeedsPermission.value = Boolean(result.needsPermission);
  reminderNeedsExactAlarm.value = Boolean(result.needsExactAlarm);
  showReminderHelp.value = Boolean(
    result.needsPermission || result.needsExactAlarm,
  );
}

/** 用户主动点「通知设置」：两个入口都给出，按需跳转。 */
function openReminderHelp(): void {
  reminderNeedsPermission.value = true;
  reminderNeedsExactAlarm.value = onApp;
  showReminderHelp.value = true;
}

function goNotificationSettings(): void {
  if (!openNotificationSettings()) {
    reminderNotice.value =
      '无法自动打开设置，请手动进入「设置 → 应用 → ListDungeon → 通知」开启';
    return;
  }
  showReminderHelp.value = false;
}

function goExactAlarmSettings(): void {
  if (!openExactAlarmSettings()) {
    reminderNotice.value =
      '无法自动打开设置，请手动进入「设置 → 应用 → 特殊权限 → 闹钟和提醒」开启';
    return;
  }
  showReminderHelp.value = false;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCount(value: number): string {
  if (value < 10000) return String(value);
  const unit = value / 10000;
  return `${unit >= 10 ? Math.round(unit) : unit.toFixed(1)} 万`;
}

function formatTime(epoch: number): string {
  const date = new Date(epoch);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function refreshBackupTime(): void {
  const last = readLastBackupAt();
  lastBackupText.value = last ? formatTime(last) : '从未备份';
}

function importErrorText(error: unknown): string {
  if (error instanceof SyntaxError) return '文件不是有效的 JSON';
  const message = messageOf(error);
  if (message === 'IMPORT_FORMAT_INVALID') {
    return '这不是 ListDungeon 备份文件';
  }
  if (message === 'IMPORT_DATA_MISSING') return '备份文件缺少数据';
  if (message.startsWith('IMPORT_DATA_INVALID')) {
    return '备份文件的数据格式不正确';
  }
  if (message.startsWith('IMPORT_SCHEMA_UNSUPPORTED')) {
    return '备份来自更新的版本，请先升级 App';
  }
  return message;
}

async function refreshData(): Promise<void> {
  try {
    const db = await getDatabase();
    const info = await db.read(async (tx) => ({
      task: await tx.get<{ n: number }>(
        'SELECT COUNT(*) AS n FROM task WHERE deleted_at IS NULL',
      ),
      card: await tx.get<{ n: number }>(
        'SELECT COUNT(*) AS n FROM card WHERE deleted_at IS NULL',
      ),
      review: await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM review'),
    }));

    stats.task = Number(info.task?.n ?? 0);
    stats.card = Number(info.card?.n ?? 0);
    stats.review = Number(info.review?.n ?? 0);
    sizeText.value = formatBytes(await getDatabaseBytes());
    dataError.value = '';
  } catch (error) {
    dataError.value = messageOf(error);
  }
}

async function exportBackup(): Promise<void> {
  if (busy.value) return;
  busy.value = 'export';
  dataMessage.value = '正在生成备份…';

  try {
    const db = await getDatabase();
    const bundle = await exportBundle(db, makeCommandContext());
    const json = serializeBundle(bundle);
    const location = await exportBackupFile(makeBackupFilename(), json);

    if (!location) {
      dataMessage.value = '已取消导出';
      return;
    }

    markBackupExported();
    refreshBackupTime();
    dataMessage.value = `已导出 ${bundle.data.task.length} 个任务、${bundle.data.card.length} 张卡、${bundle.data.actionEvent.length} 条记录 · ${formatBytes(json.length)}`;
  } catch (error) {
    dataMessage.value = `导出失败：${messageOf(error)}`;
  } finally {
    busy.value = '';
  }
}

async function importBackup(): Promise<void> {
  if (busy.value) return;
  busy.value = 'import';
  dataMessage.value = '选择备份文件…';

  try {
    const picked = await pickBackupFile();
    if (!picked) {
      dataMessage.value = '已取消导入';
      return;
    }

    const bundle = parseBundle(picked.text);
    const confirmed = await confirmModal({
      title: '导入数据',
      content: `将合并 ${bundle.data.task.length} 个任务、${bundle.data.card.length} 张卡。重复记录不会重复发经验。`,
    });
    if (!confirmed) {
      dataMessage.value = '已取消导入';
      return;
    }

    const db = await getDatabase();
    const summary = await importBundle(db, bundle, 'merge');
    dataMessage.value = `导入完成：新记录 ${summary.eventsAdded} 条，复习 ${summary.reviewsAdded} 条，更新 ${summary.entitiesUpdated} 项`;
    await refreshData();
  } catch (error) {
    dataMessage.value = `导入失败：${importErrorText(error)}`;
  } finally {
    busy.value = '';
  }
}

onMounted(() => {
  probeNativeReminder();
  refreshBackupTime();
  void refreshData();
  void settingsStore.load();
});

onShow(() => {
  tabNav.show('profile');
  void refreshData();
  if (uni.getStorageSync('listdungeon.focusStudyPlan')) {
    uni.removeStorageSync('listdungeon.focusStudyPlan');
    setTimeout(() => {
      uni.pageScrollTo({
        selector: '.study-plan-panel',
        duration: 260,
        fail: () => undefined,
      });
    }, 120);
  }
});
</script>

<template>
  <view class="ld-page has-tabbar settings-page" :class="theme.themeClass">
    <text class="ld-title">设置</text>

    <view class="ld-panel study-plan-panel">
      <view class="panel-head">
        <text class="ld-panel-title">学习计划</text>
        <text v-if="savedHint" class="saved-hint">{{ savedHint }}</text>
      </view>

      <view class="setting-row">
        <text class="setting-label">每日学习量</text>
        <view class="stepper">
          <text class="step-btn" @click="adjustDailyLimit(-1)"
            ><text class="icon-minus">−</text></text
          >
          <text class="step-value">{{ settings.dailyNewLimit }}</text>
          <text class="step-btn" @click="adjustDailyLimit(1)"
            ><text class="icon-plus-wide">＋</text></text
          >
        </view>
      </view>

      <view class="setting-row">
        <text class="setting-label">每轮复习数量</text>
        <view class="stepper">
          <text class="step-btn" @click="adjustRound(-1)"
            ><text class="icon-minus">−</text></text
          >
          <text class="step-value">{{ settings.reviewRoundLimit }}</text>
          <text class="step-btn" @click="adjustRound(1)"
            ><text class="icon-plus-wide">＋</text></text
          >
        </view>
      </view>

      <view class="setting-row">
        <text class="setting-label">目标保留率</text>
        <view class="retention-row">
          <view
            v-for="option in retentionOptions"
            :key="option.value"
            class="retention-chip"
            :class="{ 'is-active': settings.targetRetention === option.value }"
            @click="setRetention(option.value)"
          >
            <text class="retention-label">{{ option.label }}</text>
          </view>
        </view>
      </view>

      <text v-if="settingsError" class="setting-error">{{
        settingsError
      }}</text>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">外观</text>
      <view class="option-list">
        <view
          v-for="item in themeOptions"
          :key="item.id"
          class="option-row"
          :class="{ 'is-active': theme.theme === item.id }"
          @click="theme.setTheme(item.id)"
        >
          <text class="option-label">{{ item.name }}</text>
          <view class="option-radio" />
        </view>
      </view>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">提醒</text>
      <view class="action-row" @click="testLocalReminder">
        <text class="action-label">发送测试提醒</text>
      </view>
      <view v-if="onApp" class="action-row" @click="openReminderHelp">
        <text class="action-label">通知权限设置</text>
      </view>
      <text v-if="reminderNotice" class="data-message">{{
        reminderNotice
      }}</text>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">数据</text>

      <view class="data-stats">
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.task) }}</text>
          <text class="data-label">任务</text>
        </view>
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.card) }}</text>
          <text class="data-label">卡片</text>
        </view>
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.review) }}</text>
          <text class="data-label">复习记录</text>
        </view>
      </view>

      <view class="data-row">
        <text class="data-row-label">占用</text>
        <text class="data-row-value">{{ sizeText }}</text>
      </view>
      <view class="data-row">
        <text class="data-row-label">上次备份</text>
        <text class="data-row-value">{{ lastBackupText }}</text>
      </view>

      <text v-if="dataError" class="setting-error">{{ dataError }}</text>

      <view class="data-actions">
        <PixelButton :disabled="busy !== ''" block @click="exportBackup">
          {{ busy === 'export' ? '导出中…' : '导出为文件' }}
        </PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="busy !== ''"
          @click="importBackup"
        >
          {{ busy === 'import' ? '导入中…' : '从文件导入' }}
        </PixelButton>
      </view>

      <text v-if="dataMessage" class="data-message">{{ dataMessage }}</text>
    </view>

    <PixelModal
      :visible="showReminderHelp"
      title="通知与提醒权限"
      @close="showReminderHelp = false"
    >
      <text class="backup-hint">
        收不到提醒时，请允许 ListDungeon 发送通知；Android 12
        以上还需允许「闹钟和提醒」，否则到点可能延迟几分钟。
      </text>
      <view class="reminder-modal-actions">
        <PixelButton
          v-if="reminderNeedsPermission"
          block
          @click="goNotificationSettings"
        >
          去开启通知权限
        </PixelButton>
        <PixelButton
          v-if="reminderNeedsExactAlarm"
          variant="ghost"
          block
          @click="goExactAlarmSettings"
        >
          去开启闹钟权限
        </PixelButton>
        <PixelButton variant="ghost" block @click="showReminderHelp = false">
          稍后
        </PixelButton>
      </view>
    </PixelModal>

    <TabBar />
  </view>
</template>

<style scoped>
.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.saved-hint {
  font-size: var(--ld-fs-micro);
  color: var(--ld-accent);
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-top: 1px dashed var(--ld-line);
}

.panel-head + .setting-row {
  border-top: none;
}

.setting-label {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.setting-error {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  color: var(--ld-danger-text);
}

.step-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  line-height: 1;
  font-size: var(--ld-fs-icon-xs);
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.step-value {
  min-width: 42px;
  text-align: center;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-ink);
}

.retention-row {
  display: flex;
}

.retention-chip {
  margin-left: 6px;
  padding: 6px 8px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.retention-chip.is-active {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.retention-label {
  font-size: var(--ld-fs-micro);
  color: var(--ld-ink);
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 0 2px;
  border-top: 1px dashed var(--ld-line);
}

.option-row:first-child {
  border-top: none;
}

.option-label {
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
}

.option-row.is-active .option-label {
  font-weight: 700;
}

.option-radio {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  background-color: var(--ld-surface);
  border: 2px solid var(--ld-accent);
  border-radius: 999px;
}

.option-row.is-active .option-radio {
  background-color: var(--ld-accent);
  box-shadow: inset 0 0 0 4px var(--ld-surface);
}

.action-row {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0 2px;
  border-top: 1px dashed var(--ld-line);
}

.action-row:first-of-type {
  border-top: none;
}

.action-row:active {
  opacity: 0.6;
}

.action-label {
  font-size: var(--ld-fs-body-sm);
}

.data-stats {
  display: flex;
}

.data-stat {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px 0 10px;
}

.data-stat + .data-stat {
  border-left: 1px dashed var(--ld-line);
}

.data-num {
  font-size: var(--ld-fs-number);
  font-weight: 700;
  color: var(--ld-ink);
}

.data-label {
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.data-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 0;
  border-top: 1px dashed var(--ld-line);
}

.data-row-label {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-text);
}

.data-row-value {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.data-actions {
  margin-top: 14px;
}

.data-actions > * {
  margin-bottom: 10px;
}

.data-message {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-note);
  line-height: 1.5;
  color: var(--ld-success);
}

.backup-hint {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  line-height: 1.5;
  color: var(--ld-text-soft);
}

.reminder-modal-actions {
  display: flex;
  flex-direction: column;
  margin-top: 12px;
}

.reminder-modal-actions > * + * {
  margin-top: 8px;
}
</style>
