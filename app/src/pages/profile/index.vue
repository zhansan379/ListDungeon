<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app';
import { computed, onMounted, reactive, ref } from 'vue';
import { storeToRefs } from 'pinia';
import InfoSheet from '@/components/pixel/InfoSheet.vue';
import NumberDialog from '@/components/pixel/NumberDialog.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useReviewPrefsStore } from '@/stores/reviewPrefs';
import { useSettingsStore } from '@/stores/settings';
import { THEME_OPTIONS } from '@/stores/theme';
import { useTabNavStore } from '@/stores/tabNav';
import { getReviewBudget } from '@/data/services/reviewQueue';
import { localDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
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

const stats = reactive({ task: 0, card: 0, review: 0 });
const sizeText = ref('—');
const lastBackupText = ref('—');

const settingsStore = useSettingsStore();
const reviewPrefs = useReviewPrefsStore();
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

const reviewModeOptions: Array<{ id: 'buttons' | 'gesture'; name: string }> = [
  { id: 'buttons', name: '按钮评分' },
  { id: 'gesture', name: '手势滑卡' },
];

const showPlanHelp = ref(false);
const planReady = ref(false);
const plan = reactive({
  newAdded: 0,
  newLearned: 0,
  newLimit: 10,
  reviewed: 0,
  reviewLimit: 100,
});
const limitDialog = ref<'' | 'new' | 'review'>('');
const limitDialogValue = computed(() =>
  limitDialog.value === 'review'
    ? settings.value.reviewDailyLimit
    : settings.value.dailyNewLimit,
);

const planUsage = computed(() => {
  const review =
    settings.value.newCountsInReviewLimit && plan.newLearned > 0
      ? `今日复习 ${plan.reviewed}/${settings.value.reviewDailyLimit}（含新学 ${plan.newLearned}）`
      : `今日复习 ${plan.reviewed}/${settings.value.reviewDailyLimit}`;
  return [
    `今日加池 ${plan.newAdded}/${settings.value.dailyNewLimit}`,
    `今日新学 ${plan.newLearned}/${settings.value.dailyNewLimit}`,
    review,
  ].join(' · ');
});

const dailyHelp = computed(
  () =>
    `每天最多新增 ${settings.value.dailyNewLimit} 张新卡：加进学习卡池就占额度，队列每天也最多放 ${settings.value.dailyNewLimit} 张新卡出来学。前一天没学完的顺延，不会叠加。`,
);

const reviewHelp = computed(
  () =>
    `每天最多复习 ${settings.value.reviewDailyLimit} 张到期卡。到期卡超过上限时，剩下的留到明天。`,
);

const newCountsHelp = computed(() =>
  settings.value.newCountsInReviewLimit
    ? '已开启：新卡也占用每日复习额度，复习额度用完当天就不再学新卡。'
    : '已关闭：新卡和复习各用各的额度，互不影响。',
);

async function refreshPlan(): Promise<void> {
  try {
    const db = await getDatabase();
    const now = Date.now();
    const budget = await getReviewBudget(db, {
      now,
      today: localDate(now, getTimeZone()),
    });
    plan.newAdded = budget.newAdded;
    plan.newLearned = budget.newLearned;
    plan.newLimit = budget.newLimit;
    plan.reviewed = budget.reviewed;
    plan.reviewLimit = budget.reviewLimit;
    planReady.value = true;
  } catch {
    // 提示行取数失败时不显示，不影响设置本身
    planReady.value = false;
  }
}

function openLimit(kind: 'new' | 'review'): void {
  limitDialog.value = kind;
}

function saveLimit(value: number): void {
  if (limitDialog.value === 'review') {
    void settingsStore.setReviewDailyLimit(value);
  } else {
    void settingsStore.setDailyNewLimit(value);
  }
  limitDialog.value = '';
}

function toggleNewInReview(): void {
  void settingsStore.setNewCountsInReviewLimit(
    !settings.value.newCountsInReviewLimit,
  );
}

function setRetention(value: number): void {
  void settingsStore.setTargetRetention(value);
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

let refreshedAt = 0;

function refreshOverview(): void {
  refreshedAt = Date.now();
  void refreshData();
  void refreshPlan();
}

onMounted(() => {
  refreshBackupTime();
  refreshOverview();
  void settingsStore.load();
});

onShow(() => {
  const switched = tabNav.show('profile');
  // 首次 onMounted 已经刷过；短时间内来回切 tab 时也复用。
  const fresh =
    Date.now() - refreshedAt < 500 ||
    (switched && Date.now() - refreshedAt < 20_000);
  if (!fresh) refreshOverview();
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
        <view class="panel-head-main" @click="showPlanHelp = true">
          <text class="ld-panel-title">学习计划</text>
          <text class="plan-help-dot">?</text>
        </view>
        <text v-if="savedHint" class="saved-hint">{{ savedHint }}</text>
      </view>

      <view class="setting-row" @click="openLimit('new')">
        <text class="setting-label">每日新增上限（卡/天）</text>
        <view class="setting-value">
          <text class="setting-number">{{ settings.dailyNewLimit }}</text>
          <text class="setting-chevron">›</text>
        </view>
      </view>

      <view class="setting-row" @click="openLimit('review')">
        <text class="setting-label">每日复习上限（卡/天）</text>
        <view class="setting-value">
          <text class="setting-number">{{ settings.reviewDailyLimit }}</text>
          <text class="setting-chevron">›</text>
        </view>
      </view>

      <view class="setting-row">
        <text class="setting-label">新学受复习上限影响</text>
        <view
          class="toggle"
          :class="{ 'is-on': settings.newCountsInReviewLimit }"
          @click="toggleNewInReview"
        >
          <view class="toggle-knob" />
        </view>
      </view>

      <text v-if="planReady" class="plan-usage">{{ planUsage }}</text>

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
      </view>

      <text v-if="settingsError" class="setting-error">{{
        settingsError
      }}</text>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">复习</text>
      <view class="option-list">
        <view
          v-for="item in reviewModeOptions"
          :key="item.id"
          class="option-row"
          :class="{ 'is-active': reviewPrefs.mode === item.id }"
          @click="reviewPrefs.setMode(item.id)"
        >
          <text class="option-label">{{ item.name }}</text>
          <view class="option-radio" />
        </view>
      </view>
      <text class="option-hint">手势模式：双击看答案，左右上下滑评分</text>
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

    <InfoSheet
      :visible="showPlanHelp"
      title="学习计划"
      @close="showPlanHelp = false"
    >
      <view class="plan-help-block">
        <text class="plan-help-term">每日新增上限</text>
        <text class="plan-help-text">{{ dailyHelp }}</text>
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">每日复习上限</text>
        <text class="plan-help-text">{{ reviewHelp }}</text>
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">新学受复习上限影响</text>
        <text class="plan-help-text">{{ newCountsHelp }}</text>
      </view>
    </InfoSheet>

    <NumberDialog
      :visible="limitDialog !== ''"
      :title="limitDialog === 'review' ? '每日复习上限' : '每日新增上限'"
      :value="limitDialogValue"
      :max="limitDialog === 'review' ? 500 : 100"
      unit="卡/天"
      @close="limitDialog = ''"
      @confirm="saveLimit"
    />

    <TabBar />
  </view>
</template>

<style scoped>
.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.panel-head-main {
  display: flex;
  align-items: center;
}

.plan-help-dot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  margin-left: 6px;
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-muted);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: 999px;
}

.plan-usage {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.plan-help-block + .plan-help-block {
  margin-top: 14px;
}

.plan-help-term {
  display: block;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-ink);
}

.plan-help-text {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.7;
  color: var(--ld-text);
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

.setting-block {
  padding: 10px 0;
  border-top: 1px dashed var(--ld-line);
}

.settings-page .ld-panel {
  margin-top: 14px;
  padding-top: 12px;
  padding-bottom: 12px;
}

.setting-label {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.setting-value {
  display: flex;
  align-items: center;
}

.setting-number {
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.setting-chevron {
  margin-left: 6px;
  font-size: var(--ld-fs-body);
  line-height: 1;
  color: var(--ld-muted);
}

.toggle {
  position: relative;
  width: 44px;
  height: 26px;
  background-color: var(--ld-line);
  border-radius: 999px;
  transition: background-color 0.18s ease;
}

.toggle.is-on {
  background-color: var(--ld-accent);
}

.toggle-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  background-color: var(--ld-surface);
  border-radius: 999px;
  box-shadow: 0 1px 2px var(--ld-shadow);
  transition: transform 0.18s ease;
}

.toggle.is-on .toggle-knob {
  transform: translateX(18px);
}

.setting-error {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  color: var(--ld-danger-text);
}

.retention-row {
  display: flex;
  margin-top: 8px;
}

.retention-chip {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 7px 0;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.retention-chip + .retention-chip {
  margin-left: 6px;
}

.retention-chip.is-active {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.retention-label {
  font-size: var(--ld-fs-caption);
  line-height: 1.2;
  white-space: nowrap;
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

.option-hint {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  line-height: 1.5;
  color: var(--ld-muted);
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
</style>
