<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { useSettingsStore } from '@/stores/settings';
import {
  probeNativeReminder,
  reminderSupportText,
  scheduleTestReminder,
} from '@/platform/reminder';
import {
  exportBundle,
  importBundle,
  parseBundle,
  serializeBundle,
} from '@/data/transfer/exportImport';
import { makeCommandContext } from '@/platform/appContext';
import { makeBackupFilename, saveBackupFile } from '@/platform/backup';
import { getDatabase } from '@/platform/db';
import { messageOf } from '@/utils/error';

const status = ref('检测中…');
const detail = ref('正在打开本地数据库');
const ok = ref(false);
const pending = ref(0);
const busy = ref<'' | 'export' | 'import'>('');
const dataMessage = ref('');
const reminderNotice = ref('');
const showImport = ref(false);
const importText = ref('');

const settingsStore = useSettingsStore();
const {
  settings,
  saving: settingsSaving,
  error: settingsError,
  savedHint,
} = storeToRefs(settingsStore);

const retentionOptions = [
  { value: 0.85, label: '0.85 轻量' },
  { value: 0.9, label: '0.90 默认' },
  { value: 0.95, label: '0.95 稳固' },
];

function adjustNewCard(delta: number): void {
  void settingsStore.setNewCardLimit(settings.value.newCardDailyLimit + delta);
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
}

function platformSummary(): string {
  const plus = (globalThis as { plus?: { sqlite?: unknown } }).plus;
  if (!plus) return 'H5 / 浏览器';
  return `App 基座 · SQLite 模块${plus.sqlite ? '已加载' : '未加载'}`;
}

async function refreshStatus(): Promise<void> {
  try {
    const db = await getDatabase();
    const info = await db.read(async (tx) => ({
      task: await tx.get<{ n: number }>(
        'SELECT COUNT(*) AS n FROM task WHERE deleted_at IS NULL',
      ),
      version: await tx.get<{ value: string }>(
        `SELECT value FROM meta WHERE key = 'schema_version'`,
      ),
      outbox: await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox'),
    }));

    status.value = '本地数据库已就绪';
    detail.value = `${platformSummary()} · schema v${info.version?.value ?? '?'} · 任务 ${info.task?.n ?? 0} 条`;
    pending.value = Number(info.outbox?.n ?? 0);
    ok.value = true;
  } catch (error) {
    status.value = '未连接本地数据库';
    detail.value = `${platformSummary()} · ${messageOf(error)}`;
    pending.value = 0;
    ok.value = false;
  }
}

function writeClipboard(data: string): Promise<void> {
  return new Promise((resolve, reject) => {
    uni.setClipboardData({
      data,
      success: () => resolve(),
      fail: () => reject(new Error('剪贴板写入失败')),
    });
  });
}

function readClipboard(): Promise<string> {
  return new Promise((resolve, reject) => {
    uni.getClipboardData({
      success: (result) => resolve(String(result.data ?? '')),
      fail: () => reject(new Error('剪贴板读取失败')),
    });
  });
}

function askConfirm(title: string, content: string): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title,
      content,
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

function notify(title: string, content: string): void {
  uni.showModal({ title, content, showCancel: false });
}

async function exportBackup(): Promise<void> {
  if (busy.value) return;
  busy.value = 'export';
  dataMessage.value = '正在生成备份…';

  try {
    const db = await getDatabase();
    const bundle = await exportBundle(db, makeCommandContext());
    const json = serializeBundle(bundle);

    let location = '剪贴板';
    try {
      await writeClipboard(json);
    } catch {
      location = await saveBackupFile(makeBackupFilename(), json);
    }

    const sizeKb = Math.max(1, Math.round(json.length / 1024));
    dataMessage.value = `已导出 ${bundle.data.actionEvent.length} 条事件、${bundle.data.task.length} 个任务、${bundle.data.card.length} 张卡 · ${sizeKb} KB · ${location}`;
    notify('备份已导出', `JSON 已保存到${location}。请妥善保管。`);
  } catch (error) {
    const message = messageOf(error);
    dataMessage.value = `导出失败：${message}`;
    notify('导出失败', message);
  } finally {
    busy.value = '';
  }
}

async function doImport(raw: string): Promise<boolean> {
  const bundle = parseBundle(raw);
  const confirmed = await askConfirm(
    '导入数据',
    `将合并 ${bundle.data.actionEvent.length} 条事件、${bundle.data.task.length} 个任务、${bundle.data.card.length} 张卡。重复事件不会重复发经验。`,
  );
  if (!confirmed) return false;

  const db = await getDatabase();
  const summary = await importBundle(db, bundle, 'merge');
  dataMessage.value = `导入完成：事件 +${summary.eventsAdded}，复习 +${summary.reviewsAdded}，实体更新 ${summary.entitiesUpdated}`;
  await refreshStatus();
  notify('导入完成', dataMessage.value);
  return true;
}

async function importBackup(): Promise<void> {
  if (busy.value) return;
  busy.value = 'import';
  dataMessage.value = '正在读取剪贴板…';

  let raw = '';
  try {
    raw = await readClipboard();
  } catch {
    busy.value = '';
    dataMessage.value = '剪贴板不可用，请手动粘贴备份 JSON';
    showImport.value = true;
    return;
  }

  if (!raw.trim()) {
    busy.value = '';
    dataMessage.value = '剪贴板为空，请手动粘贴备份 JSON';
    showImport.value = true;
    return;
  }

  try {
    const imported = await doImport(raw);
    if (!imported) dataMessage.value = '已取消导入';
  } catch (error) {
    importText.value = raw;
    showImport.value = true;
    dataMessage.value = `导入失败：${messageOf(error)}`;
  } finally {
    busy.value = '';
  }
}

async function submitImport(): Promise<void> {
  if (busy.value) return;
  const raw = importText.value.trim();
  if (!raw) {
    dataMessage.value = '请粘贴备份 JSON';
    return;
  }

  busy.value = 'import';
  try {
    const imported = await doImport(raw);
    if (imported) {
      showImport.value = false;
      importText.value = '';
    }
  } catch (error) {
    dataMessage.value = `导入失败：${messageOf(error)}`;
  } finally {
    busy.value = '';
  }
}

onMounted(() => {
  probeNativeReminder();
  void refreshStatus();
  void settingsStore.load();
});
</script>

<template>
  <view class="ld-page">
    <text class="ld-eyebrow">LISTDUNGEON / M2</text>
    <text class="ld-title">我的</text>
    <text class="ld-sub">本地优先：未登录也能完整使用，云同步放到 P1。</text>

    <view class="ld-panel">
      <text class="ld-panel-title">运行状态</text>
      <view class="status-line">
        <view class="status-dot" :class="ok ? 'status-ok' : 'status-off'" />
        <text class="status-text">{{ status }}</text>
      </view>
      <text class="status-detail">{{ detail }}</text>
    </view>

    <view class="ld-panel">
      <view class="panel-head">
        <text class="ld-panel-title">学习计划</text>
        <text v-if="savedHint" class="saved-hint">{{ savedHint }}</text>
      </view>

      <view class="setting-row">
        <view class="setting-copy">
          <text class="setting-label">每日新卡上限</text>
          <text class="setting-hint">0–100 张</text>
        </view>
        <view class="stepper">
          <text class="step-btn" @click="adjustNewCard(-1)">−</text>
          <text class="step-value">{{ settings.newCardDailyLimit }}</text>
          <text class="step-btn" @click="adjustNewCard(1)">＋</text>
        </view>
      </view>

      <view class="setting-row">
        <view class="setting-copy">
          <text class="setting-label">每轮复习数量</text>
          <text class="setting-hint">1–100 张</text>
        </view>
        <view class="stepper">
          <text class="step-btn" @click="adjustRound(-1)">−</text>
          <text class="step-value">{{ settings.reviewRoundLimit }}</text>
          <text class="step-btn" @click="adjustRound(1)">＋</text>
        </view>
      </view>

      <view class="setting-block">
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
        <text class="setting-note">
          MVP 使用简化调度；保留率在 P1 接入 FSRS 后生效。
        </text>
      </view>

      <view class="setting-row">
        <view class="setting-copy">
          <text class="setting-label">本地提醒</text>
          <text class="setting-hint">{{ reminderSupportText() }}</text>
        </view>
        <text class="reminder-test" @click="testLocalReminder">测试提醒</text>
      </view>

      <text v-if="reminderNotice" class="data-message">{{
        reminderNotice
      }}</text>

      <text v-if="settingsError" class="setting-error">{{
        settingsError
      }}</text>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">数据与备份</text>
      <text class="data-note">
        导出会优先复制 JSON
        到剪贴板，失败时保存为文件；导入支持剪贴板或手动粘贴，重复事件不会重复发经验。
      </text>

      <view class="data-actions">
        <PixelButton :disabled="busy !== ''" block @click="exportBackup">
          {{ busy === 'export' ? '导出中…' : '导出备份' }}
        </PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="busy !== ''"
          @click="importBackup"
        >
          {{ busy === 'import' ? '导入中…' : '从剪贴板导入' }}
        </PixelButton>
      </view>

      <text v-if="dataMessage" class="data-message">{{ dataMessage }}</text>

      <view class="data-meta">
        <text class="data-meta-text">待同步 {{ pending }} 条</text>
        <text class="data-meta-text">仅本机 · 未上传</text>
      </view>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">下一步</text>
      <view class="ld-row">
        <text class="ld-row-text">P1：登录、云同步与双设备合并</text>
      </view>
      <view class="ld-row">
        <text class="ld-row-text">P1：文件导出、提醒与算法设置</text>
      </view>
    </view>

    <text class="ld-footer">数据属于用户</text>

    <PixelModal
      :visible="showImport"
      title="粘贴备份数据"
      @close="showImport = false"
    >
      <textarea
        v-model="importText"
        class="backup-textarea"
        placeholder="粘贴导出的 JSON…"
      />
      <text class="backup-hint">
        合并导入不会重复发经验；导入前请先导出当前数据。
      </text>
      <view class="backup-actions">
        <PixelButton variant="ghost" @click="showImport = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!importText.trim() || busy !== ''"
          @click="submitImport"
        >
          {{ busy === 'import' ? '导入中…' : '合并导入' }}
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.status-line {
  display: flex;
  align-items: center;
}

.status-dot {
  width: 10px;
  height: 10px;
  margin-right: 10px;
  border: 2px solid #3b3a36;
}

.status-ok {
  background-color: #6b7f63;
}

.status-off {
  background-color: #b96a5b;
}

.status-text {
  font-size: 14px;
  font-weight: 700;
  color: #3b3a36;
}

.status-detail {
  display: block;
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: #6f6a60;
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.saved-hint {
  font-size: 10px;
  color: #6b7f63;
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-top: 1px dashed #d8cfc0;
}

.panel-head + .setting-row {
  border-top: none;
}

.setting-copy {
  flex: 1;
}

.setting-label {
  display: block;
  font-size: 13px;
  color: #3b3a36;
}

.setting-hint {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #8a8175;
}

.reminder-test {
  font-size: 11px;
  color: #6b7f63;
}

.step-btn {
  width: 28px;
  height: 28px;
  text-align: center;
  line-height: 24px;
  font-size: 16px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.step-value {
  min-width: 42px;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  color: #3b3a36;
}

.setting-block {
  padding-top: 10px;
  border-top: 1px dashed #d8cfc0;
}

.retention-row {
  display: flex;
  margin-top: 8px;
}

.retention-chip {
  flex: 1;
  margin-right: 6px;
  padding: 7px 0;
  text-align: center;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.retention-chip:last-child {
  margin-right: 0;
}

.retention-chip.is-active {
  background-color: #e6eadf;
  box-shadow: inset 0 0 0 2px #6b7f63;
}

.retention-label {
  font-size: 10px;
  color: #3b3a36;
}

.setting-note {
  display: block;
  margin-top: 8px;
  font-size: 10px;
  line-height: 1.5;
  color: #8a8175;
}

.setting-error {
  display: block;
  margin-top: 8px;
  font-size: 11px;
  color: #a65d4e;
}

.data-note {
  display: block;
  margin-bottom: 12px;
  font-size: 12px;
  line-height: 1.6;
  color: #6f6a60;
}

.data-actions > * {
  margin-bottom: 10px;
}

.data-message {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.5;
  color: #5d7355;
}

.data-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 10px;
}

.data-meta-text {
  font-size: 10px;
  color: #8a8175;
}

.backup-textarea {
  width: 100%;
  height: 180px;
  padding: 10px 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 11px;
  line-height: 1.5;
  color: #3b3a36;
}

.backup-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 11px;
  line-height: 1.5;
  color: #3b3a36;
  background-color: transparent;
}

.backup-hint {
  display: block;
  margin-top: 8px;
  font-size: 11px;
  line-height: 1.5;
  color: #6f6a60;
}

.backup-actions {
  display: flex;
  margin-top: 12px;
}

.backup-actions > * {
  flex: 1;
}

.backup-actions > *:first-child {
  margin-right: 8px;
}
</style>
