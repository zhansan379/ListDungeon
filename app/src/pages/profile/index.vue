<script setup lang="ts">
import { onHide, onShow } from '@dcloudio/uni-app';
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { storeToRefs } from 'pinia';
import InfoSheet from '@/components/pixel/InfoSheet.vue';
import NumberDialog from '@/components/pixel/NumberDialog.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import TabBar from '@/components/TabBar.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useMottoStore } from '@/stores/motto';
import { useQuestViewPrefsStore } from '@/stores/questViewPrefs';
import { useReviewPrefsStore } from '@/stores/reviewPrefs';
import { useSettingsStore } from '@/stores/settings';
import { THEME_OPTIONS } from '@/stores/theme';
import { useTabNavStore } from '@/stores/tabNav';
import { useUiModeStore } from '@/stores/uiMode';
import { getReviewBudget } from '@/data/services/reviewQueue';
import { QUADRANTS } from '@/domain/quadrant';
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
const questView = useQuestViewPrefsStore();
const motto = useMottoStore();
const theme = usePageTheme();
const tabNav = useTabNavStore();
const ui = useUiModeStore();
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
const showQuadrantHelp = ref(false);
const showReviewHelp = ref(false);
const quadrantNumerals = ['I', 'II', 'III', 'IV'];
const quadrantHelpItems = QUADRANTS;
const planReady = ref(false);
const plan = reactive({
  newLearned: 0,
  reviewed: 0,
  newPoolCount: 0,
});
const limitDialog = ref<'' | 'new' | 'review'>('');
const limitDialogValue = computed(() =>
  limitDialog.value === 'review'
    ? settings.value.reviewDailyLimit
    : settings.value.dailyNewLimit,
);

const newPresets = [
  { value: 5, label: '轻松' },
  { value: 10, label: '标准' },
  { value: 20, label: '冲刺' },
];

const planUsage = computed(() => {
  const parts = [
    `今日 新学 ${plan.newLearned}/${settings.value.dailyNewLimit}`,
    `复习 ${plan.reviewed}/${settings.value.reviewDailyLimit}`,
  ];
  if (plan.newPoolCount > 0) parts.push(`排队 ${plan.newPoolCount}`);
  return parts.join(' · ');
});

const dailyHelp = computed(
  () =>
    `每天最多学 ${settings.value.dailyNewLimit} 张新卡。没学完的顺延到后面，不会因为积压翻倍；把卡加入学习不限额，只是排进待学队列。`,
);

const reviewHelp = computed(
  () =>
    `每天先复习到期的卡，再学新卡。复习上限默认是 ${settings.value.dailyNewLimit} × 10 = ${settings.value.dailyNewLimit * 10}，到期多的时候新卡自动让路；可以在下面手动改。`,
);

async function refreshPlan(): Promise<void> {
  try {
    const db = await getDatabase();
    const now = Date.now();
    const budget = await getReviewBudget(db, {
      now,
      today: localDate(now, getTimeZone()),
    });
    plan.newLearned = budget.newLearned;
    plan.reviewed = budget.reviewed;
    plan.newPoolCount = budget.newPoolCount;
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

function setDailyPreset(value: number): void {
  void settingsStore.setDailyNewLimit(value);
}

function resetReviewLimit(): void {
  void settingsStore.setReviewLimitAuto(true);
}

function setRetention(value: number): void {
  void settingsStore.setTargetRetention(value);
}

const mottoCount = computed(() => motto.items.length);

function openMottos(): void {
  uni.navigateTo({ url: '/pages/profile/mottos' });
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
      content: ui.labels.mergeNote(
        bundle.data.task.length,
        bundle.data.card.length,
      ),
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
let focusScrollTimer: ReturnType<typeof setTimeout> | undefined;

function clearFocusScrollTimer(): void {
  if (focusScrollTimer) {
    clearTimeout(focusScrollTimer);
    focusScrollTimer = undefined;
  }
}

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
    clearFocusScrollTimer();
    focusScrollTimer = setTimeout(() => {
      focusScrollTimer = undefined;
      uni.pageScrollTo({
        selector: '.study-plan-panel',
        duration: 260,
        fail: () => undefined,
      });
    }, 120);
  }
});

onHide(clearFocusScrollTimer);

onUnmounted(clearFocusScrollTimer);
</script>

<template>
  <view class="ld-page has-tabbar settings-page" :class="theme.themeClass">
    <text class="ld-title">设置</text>

    <view class="ld-panel study-plan-panel">
      <view class="panel-head">
        <view class="panel-head-main" @click="showPlanHelp = true">
          <text class="ld-panel-title">学习计划</text>
          <text class="help-dot">?</text>
        </view>
        <text v-if="savedHint" class="saved-hint">{{ savedHint }}</text>
      </view>

      <view class="setting-row" @click="openLimit('new')">
        <text class="setting-label">每天新学（张/天）</text>
        <view class="setting-value">
          <text class="setting-number">{{ settings.dailyNewLimit }}</text>
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>

      <view class="retention-row preset-row">
        <view
          v-for="preset in newPresets"
          :key="preset.value"
          class="retention-chip"
          :class="{ 'is-active': settings.dailyNewLimit === preset.value }"
          @click="setDailyPreset(preset.value)"
        >
          <text class="retention-label"
            >{{ preset.label }} {{ preset.value }}</text
          >
        </view>
      </view>

      <text v-if="planReady" class="plan-usage">{{ planUsage }}</text>

      <view class="setting-row" @click="openLimit('review')">
        <text class="setting-label">每日复习上限</text>
        <view class="setting-value">
          <text v-if="settings.reviewLimitAuto" class="setting-tag">自动</text>
          <text class="setting-number">{{ settings.reviewDailyLimit }}</text>
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>
      <text
        v-if="!settings.reviewLimitAuto"
        class="setting-reset"
        @click="resetReviewLimit"
        >恢复自动</text
      >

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
      <text class="ld-panel-title">{{ ui.labels.taskSection }}</text>
      <view class="setting-row" @click="openMottos">
        <text class="setting-label">励志语句</text>
        <view class="setting-value">
          <text class="setting-number">{{ mottoCount }} 句</text>
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>
      <view
        class="setting-row"
        @click="questView.setQuadrantEnabled(!questView.quadrantEnabled)"
      >
        <view class="setting-label-group">
          <text class="setting-label">四象限</text>
          <text class="help-dot" @click.stop="showQuadrantHelp = true">?</text>
        </view>
        <view
          class="setting-switch"
          :class="{ 'is-on': questView.quadrantEnabled }"
        >
          <view class="setting-switch-knob" />
        </view>
      </view>
    </view>

    <view class="ld-panel">
      <view class="panel-head-main">
        <text class="ld-panel-title">复习</text>
        <text class="help-dot" @click="showReviewHelp = true">?</text>
      </view>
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
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">外观</text>
      <view class="setting-row" @click="ui.setAdventure(!ui.isAdventure)">
        <text class="setting-label">冒险模式</text>
        <view class="setting-switch" :class="{ 'is-on': ui.isAdventure }">
          <view class="setting-switch-knob" />
        </view>
      </view>
      <text class="option-hint"
        >开启后使用冒险主题文案，并显示经验与等级。</text
      >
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
        <text class="plan-help-term">每天新学</text>
        <text class="plan-help-text">{{ dailyHelp }}</text>
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">复习优先</text>
        <text class="plan-help-text">{{ reviewHelp }}</text>
      </view>
    </InfoSheet>

    <InfoSheet
      :visible="showQuadrantHelp"
      title="四象限工作法"
      @close="showQuadrantHelp = false"
    >
      <text class="quadrant-help-desc"
        >把任务按「重要 × 紧急」分成四类，先做真正重要的事</text
      >
      <view class="quadrant-help-list">
        <view
          v-for="(item, index) in quadrantHelpItems"
          :key="item.key"
          class="quadrant-help-item"
        >
          <view class="quadrant-help-dot" :class="`is-${item.key}`" />
          <view class="quadrant-help-info">
            <text class="quadrant-help-name"
              >{{ quadrantNumerals[index] }} {{ item.label }}</text
            >
            <text class="quadrant-help-action">{{ item.action }}</text>
          </view>
        </view>
      </view>
      <view class="quadrant-help-matrix">
        <view
          v-for="item in quadrantHelpItems"
          :key="item.key"
          class="quadrant-help-cell"
          :class="`is-${item.key}`"
        />
        <text class="quadrant-help-chip">任务</text>
      </view>
      <text class="quadrant-help-tip">长按任务，拖到其他象限</text>
    </InfoSheet>

    <InfoSheet
      :visible="showReviewHelp"
      title="复习模式"
      @close="showReviewHelp = false"
    >
      <view class="plan-help-block">
        <text class="plan-help-term">按钮评分</text>
        <text class="plan-help-text"
          >先揭晓答案，再点「忘记 / 模糊 / 认识」按钮。</text
        >
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">手势滑卡</text>
        <text class="plan-help-text"
          >双击揭晓答案；长按卡片后滑动：← 忘记，↑ 模糊，→ 认识，↓ 跳过。</text
        >
      </view>
    </InfoSheet>

    <NumberDialog
      :visible="limitDialog !== ''"
      :title="limitDialog === 'review' ? '每日复习上限' : '每日新增上限'"
      :value="limitDialogValue"
      :max="limitDialog === 'review' ? 1000 : 100"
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
  margin-bottom: 10px;
}

.panel-head-main .ld-panel-title {
  margin-bottom: 0;
}

.help-dot {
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

.setting-label-group {
  display: flex;
  align-items: center;
}

.quadrant-help-desc {
  display: block;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.7;
  color: var(--ld-text);
}

.quadrant-help-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 16px;
}

.quadrant-help-item {
  display: flex;
  align-items: flex-start;
}

.quadrant-help-dot {
  flex: none;
  width: 9px;
  height: 9px;
  margin-top: 5px;
  margin-right: 10px;
  background-color: var(--q-color);
  border-radius: 999px;
}

.quadrant-help-info {
  display: flex;
  flex-direction: column;
}

.quadrant-help-name {
  font-size: var(--ld-fs-body);
  font-weight: 600;
  line-height: 1.4;
  color: var(--ld-ink);
}

.quadrant-help-action {
  margin-top: 1px;
  font-size: var(--ld-fs-note);
  line-height: 1.4;
  color: var(--ld-muted);
}

.quadrant-help-matrix {
  position: relative;
  display: grid;
  grid-template-rows: repeat(2, 1fr);
  grid-template-columns: repeat(2, 1fr);
  width: 132px;
  height: 88px;
  margin: 18px auto 0;
  overflow: hidden;
  border-radius: 10px;
}

.quadrant-help-cell {
  background-color: var(--q-color);
}

.quadrant-help-chip {
  position: absolute;
  top: 50%;
  left: 50%;
  padding: 4px 10px;
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border-radius: 6px;
  box-shadow: 0 1px 3px var(--ld-shadow);
  transform: translate(-50%, -50%);
}

.quadrant-help-tip {
  display: block;
  margin-top: 12px;
  font-size: var(--ld-fs-micro);
  text-align: center;
  color: var(--ld-muted);
}

.quadrant-help-dot.is-q1,
.quadrant-help-cell.is-q1 {
  --q-color: var(--ld-q1);
}

.quadrant-help-dot.is-q2,
.quadrant-help-cell.is-q2 {
  --q-color: var(--ld-q2);
}

.quadrant-help-dot.is-q3,
.quadrant-help-cell.is-q3 {
  --q-color: var(--ld-q3);
}

.quadrant-help-dot.is-q4,
.quadrant-help-cell.is-q4 {
  --q-color: var(--ld-q4);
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

.setting-switch {
  position: relative;
  width: 44px;
  height: 24px;
  background-color: var(--ld-track);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: 999px;
  transition: background-color var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.setting-switch-knob {
  position: absolute;
  top: 50%;
  left: 2px;
  width: 16px;
  height: 16px;
  background-color: var(--ld-surface);
  border-radius: 999px;
  transform: translateY(-50%);
  transition: transform var(--ld-dur-move) var(--ld-ease-travel);
}

.setting-switch.is-on {
  background-color: var(--ld-accent);
}

.setting-switch.is-on .setting-switch-knob {
  /* 44 - 2*border - 16(knob) - 2*2(内边距) = 24 - 2*border */
  transform: translate(calc(24px - var(--ld-stroke-w) * 2), -50%);
}

.setting-value {
  display: flex;
  align-items: center;
}

.setting-tag {
  margin-right: 6px;
  padding: 1px 6px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: 999px;
}

.setting-reset {
  display: inline-block;
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent-deep);
}

.preset-row {
  margin-top: 8px;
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
