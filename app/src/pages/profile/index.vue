<script setup lang="ts">
import { onHide, onShow } from '@dcloudio/uni-app';
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import InfoSheet from '@/components/pixel/InfoSheet.vue';
import NumberDialog from '@/components/pixel/NumberDialog.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import TabBar from '@/components/TabBar.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useMottoStore } from '@/stores/motto';
import { useNoteStore } from '@/stores/note';
import { useQuestStore } from '@/stores/quest';
import { useQuestViewPrefsStore } from '@/stores/questViewPrefs';
import { useReviewPrefsStore } from '@/stores/reviewPrefs';
import { useSettingsStore } from '@/stores/settings';
import { reloadTaskTags } from '@/composables/useTaskTags';
import { THEME_OPTIONS } from '@/stores/theme';
import { useTabNavStore } from '@/stores/tabNav';
import { useUiModeStore } from '@/stores/uiMode';
import { LOCALE_OPTIONS, setAppLocale, type AppLocale } from '@/i18n';
import { getReviewBudget } from '@/data/services/reviewQueue';
import { readActiveFocus } from '@/data/services/focusService';
import { resetUserData } from '@/data/services/resetService';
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
import { applyBackupPrefs, collectBackupPrefs } from '@/platform/backupPrefs';
import {
  loadWebDavSyncState,
  readWebDavConfig,
  rebuildWebDavSnapshot,
  runWebDavSync,
  saveWebDavConfig,
  testWebDavConnection,
} from '@/platform/syncClient';
import { SyncError, type WebDavConfig } from '@/data/transfer/webdavSync';
import { getDatabase, getDatabaseBytes } from '@/platform/db';
import {
  cancelBreakEnd,
  cancelFocusLive,
  cancelRestReminder,
} from '@/platform/focusNotify';
import { openNotificationSettings, syncReminders } from '@/platform/reminder';
import { restartApp } from '@/platform/restart';
import { confirmModal } from '@/utils/confirm';
import { messageOf } from '@/utils/error';

const busy = ref<'' | 'export' | 'import' | 'clear'>('');
const dataMessage = ref('');
const dataError = ref('');

const stats = reactive({ task: 0, card: 0, review: 0 });
const sizeText = ref('—');
const lastBackupText = ref('—');
const webdav = reactive<WebDavConfig>(readWebDavConfig());
const syncBusy = ref<'' | 'test' | 'sync'>('');
const syncMessage = ref('');
const syncError = ref('');
const syncLastText = ref('—');

const settingsStore = useSettingsStore();
const reviewPrefs = useReviewPrefsStore();
const questView = useQuestViewPrefsStore();
const quest = useQuestStore();
const motto = useMottoStore();
const notes = useNoteStore();
const theme = usePageTheme();
const tabNav = useTabNavStore();
const ui = useUiModeStore();
const { t, locale } = useI18n();
const localeOptions = LOCALE_OPTIONS;
const themeOptions = computed(() =>
  THEME_OPTIONS.map((item) => ({
    ...item,
    name:
      item.id === 'paper'
        ? t('components.themePaper')
        : t('components.themeAdaptly'),
  })),
);
const {
  settings,
  error: settingsError,
  savedHint,
} = storeToRefs(settingsStore);

const retentionOptions = computed(() => [
  { value: 0.85, label: t('settings.retentionRelaxed') },
  { value: 0.9, label: t('settings.retentionBalanced') },
  { value: 0.95, label: t('settings.retentionSolid') },
]);

const reviewModeOptions = computed<
  Array<{ id: 'buttons' | 'gesture'; name: string }>
>(() => [
  { id: 'buttons', name: t('settings.reviewModeButtons') },
  { id: 'gesture', name: t('settings.reviewModeGesture') },
]);

const showPlanHelp = ref(false);
const showQuadrantHelp = ref(false);
const showReviewHelp = ref(false);
const quadrantNumerals = ['I', 'II', 'III', 'IV'];
const quadrantHelpItems = computed(() =>
  QUADRANTS.map((item) => {
    const suffix = item.key.toUpperCase();
    return {
      ...item,
      label: t(`domain.quadrant${suffix}`),
      action: t(`domain.quadrant${suffix}Action`),
    };
  }),
);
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

const newPresets = computed(() => [
  { value: 5, label: t('settings.presetRelaxed') },
  { value: 10, label: t('settings.presetStandard') },
  { value: 20, label: t('settings.presetSprint') },
]);

const planUsage = computed(() => {
  const parts = [
    t('settings.planTodayNew', {
      learned: plan.newLearned,
      limit: settings.value.dailyNewLimit,
    }),
    t('settings.planReview', {
      reviewed: plan.reviewed,
      limit: settings.value.reviewDailyLimit,
    }),
  ];
  if (plan.newPoolCount > 0) {
    parts.push(t('settings.planQueue', { count: plan.newPoolCount }));
  }
  return parts.join(' · ');
});

const dailyHelp = computed(() =>
  t('settings.dailyHelp', { limit: settings.value.dailyNewLimit }),
);

const reviewHelp = computed(() =>
  t('settings.reviewHelp', {
    limit: settings.value.dailyNewLimit,
    total: settings.value.dailyNewLimit * 10,
  }),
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

function openTags(): void {
  uni.navigateTo({ url: '/pages/profile/tags' });
}

function openNotes(): void {
  if (!notes.enabled) notes.setEnabled(true);
  // 便签是 tabBar 页面，只能 switchTab。
  uni.switchTab({ url: '/pages/note/index' });
}

function toggleNotes(): void {
  notes.setEnabled(!notes.enabled);
}

function openReminderSettings(): void {
  if (openNotificationSettings()) return;
  uni.showToast({ title: t('settings.reminderOpenFailed'), icon: 'none' });
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 同步流量：0 也要显示 0 B，方便确认这次到底有没有产生流量。 */
function formatTrafficBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function trafficSuffix(result: {
  uploadedBytes: number;
  downloadedBytes: number;
}): string {
  return t('settings.syncTraffic', {
    up: formatTrafficBytes(result.uploadedBytes),
    down: formatTrafficBytes(result.downloadedBytes),
  });
}

function lastSyncText(
  epoch: number,
  uploadedBytes: number,
  downloadedBytes: number,
): string {
  return `${formatTime(epoch)} · ${t('settings.syncTrafficPlain', {
    up: formatTrafficBytes(uploadedBytes),
    down: formatTrafficBytes(downloadedBytes),
  })}`;
}

function formatCount(value: number): string {
  if (value < 10000) return String(value);
  const unit = value / 10000;
  if (locale.value === 'en-US') {
    const thousands = value / 1000;
    return `${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1)}k`;
  }
  return t('settings.sizeUnitWan', {
    value: unit >= 10 ? Math.round(unit) : unit.toFixed(1),
  });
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
  lastBackupText.value = last ? formatTime(last) : t('settings.neverBackedUp');
}

function persistWebDav(): void {
  saveWebDavConfig(webdav);
}

function syncErrorTextFromCode(code: string): string {
  switch (code) {
    case 'SYNC_NOT_CONFIGURED':
      return t('settings.syncErrNotConfigured');
    case 'SYNC_SERVER_INVALID':
      return t('settings.syncErrServer');
    case 'SYNC_AUTH_FAILED':
    case 'SYNC_FORBIDDEN':
      return t('settings.syncErrAuth');
    case 'SYNC_QUOTA_EXCEEDED':
      return t('settings.syncErrQuota');
    case 'SYNC_SERVER_ERROR':
    case 'SYNC_HTTP_ERROR':
      return t('settings.syncErrHttp');
    case 'SYNC_PASSPHRASE_REQUIRED':
      return t('settings.syncErrPassRequired');
    case 'SYNC_DECRYPT_FAILED':
      return t('settings.syncErrDecrypt');
    case 'SYNC_CRYPTO_UNAVAILABLE':
      return t('settings.syncErrCrypto');
    case 'SYNC_CONFLICT':
      return t('settings.syncErrConflict');
    case 'SYNC_FORMAT_INVALID':
    case 'SYNC_VERSION_UNSUPPORTED':
      return t('settings.syncErrData');
    default:
      return code;
  }
}

function syncErrorText(error: unknown): string {
  if (error instanceof SyncError) {
    if (error.status === 409) return t('settings.syncErrFolderMissing');
    return syncErrorTextFromCode(error.code);
  }
  const message = messageOf(error);
  if (message.startsWith('IMPORT_')) return t('settings.syncErrData');
  if (message.startsWith('WEBDAV_')) return t('settings.syncErrNetwork');
  return message;
}

async function refreshSyncState(): Promise<void> {
  try {
    const state = await loadWebDavSyncState();
    syncLastText.value = state.lastSyncAt
      ? lastSyncText(
          state.lastSyncAt,
          state.lastUploadedBytes,
          state.lastDownloadedBytes,
        )
      : t('settings.syncNever');
    if (state.lastError) {
      syncError.value = syncErrorTextFromCode(state.lastError);
    }
  } catch {
    // 同步状态读不到时保持空态
  }
}

async function testSync(): Promise<void> {
  if (busy.value || syncBusy.value) return;
  persistWebDav();
  syncBusy.value = 'test';
  syncMessage.value = t('settings.syncTesting');
  syncError.value = '';
  try {
    const result = await testWebDavConnection({ ...webdav });
    syncMessage.value = result.fileExists
      ? t('settings.syncTestOkFile')
      : t('settings.syncTestOk');
  } catch (error) {
    syncMessage.value = '';
    syncError.value = syncErrorText(error);
  } finally {
    syncBusy.value = '';
  }
}

async function syncNow(): Promise<void> {
  if (busy.value || syncBusy.value) return;
  persistWebDav();
  syncBusy.value = 'sync';
  syncMessage.value = t('settings.syncing');
  syncError.value = '';
  try {
    const result = await runWebDavSync();
    let message: string;
    if (result.pushed) {
      message = result.pulled
        ? t('settings.syncDoneBoth')
        : t('settings.syncDonePush');
    } else if (result.pulled) {
      message = t('settings.syncDonePull');
    } else {
      message = t('settings.syncDoneNoop');
    }
    syncMessage.value = `${message}${trafficSuffix(result)}`;
    syncLastText.value = lastSyncText(
      Date.now(),
      result.uploadedBytes,
      result.downloadedBytes,
    );
    await refreshData();
    await reloadTaskTags();
    await quest.refresh();
    const db = await getDatabase();
    void syncReminders(db).catch(() => undefined);
  } catch (error) {
    syncMessage.value = '';
    syncError.value = syncErrorText(error);
    await refreshSyncState();
  } finally {
    syncBusy.value = '';
  }
}

function importErrorText(error: unknown): string {
  if (error instanceof SyntaxError) return t('settings.errNotJson');
  const message = messageOf(error);
  if (message === 'IMPORT_FORMAT_INVALID') {
    return t('settings.errNotBackup');
  }
  if (message === 'IMPORT_DATA_MISSING') return t('settings.errMissingData');
  if (message.startsWith('IMPORT_DATA_INVALID')) {
    return t('settings.errInvalidData');
  }
  if (message.startsWith('IMPORT_SCHEMA_UNSUPPORTED')) {
    return t('settings.errNewerVersion');
  }
  return message;
}

function changeLocale(next: AppLocale): void {
  setAppLocale(next);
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
  dataMessage.value = t('settings.generatingBackup');

  try {
    const db = await getDatabase();
    const bundle = await exportBundle(db, makeCommandContext(), {
      includeSettings: true,
    });
    bundle.prefs = collectBackupPrefs();
    const json = serializeBundle(bundle);
    const location = await exportBackupFile(makeBackupFilename(), json);

    if (!location) {
      dataMessage.value = t('settings.exportCanceled');
      return;
    }

    markBackupExported();
    refreshBackupTime();
    dataMessage.value = t('settings.exportDone', {
      tasks: bundle.data.task.filter((task) => task.deleted_at === null).length,
      cards: bundle.data.card.filter((card) => card.deleted_at === null).length,
      events: bundle.data.actionEvent.length,
      size: formatBytes(json.length),
    });
  } catch (error) {
    dataMessage.value = t('settings.exportFailed', {
      error: messageOf(error),
    });
  } finally {
    busy.value = '';
  }
}

async function importBackup(): Promise<void> {
  if (busy.value) return;
  busy.value = 'import';
  dataMessage.value = t('settings.choosingFile');
  syncError.value = '';

  try {
    const picked = await pickBackupFile();
    if (!picked) {
      dataMessage.value = t('settings.importCanceled');
      return;
    }

    const bundle = parseBundle(picked.text);
    const confirmed = await confirmModal({
      title: t('settings.importTitle'),
      content: ui.labels.mergeNote(
        bundle.data.task.length,
        bundle.data.card.length,
      ),
    });
    if (!confirmed) {
      dataMessage.value = t('settings.importCanceled');
      return;
    }

    const db = await getDatabase();
    const summary = await importBundle(db, bundle, 'merge', {
      applySettings: true,
    });
    const prefsChanged = applyBackupPrefs(bundle.prefs);
    dataMessage.value = t('settings.importDone', {
      events: summary.eventsAdded,
      reviews: summary.reviewsAdded,
      entities: summary.entitiesUpdated,
    });
    await refreshData();
    await settingsStore.load();
    await reloadTaskTags();
    await quest.refresh();
    void syncReminders(db).catch(() => undefined);

    // 文件导入不会写 outbox；已配云同步时补推一份快照，
    // 否则其它设备通过增量同步看不到这次恢复的数据。
    const syncConfig = readWebDavConfig();
    if (syncConfig.username && syncConfig.password) {
      try {
        const result = await rebuildWebDavSnapshot();
        dataMessage.value = t('settings.importSnapshotDone', {
          size: formatBytes(result.uploadedBytes),
        });
        await refreshSyncState();
      } catch (errorValue) {
        syncError.value = syncErrorText(errorValue);
      }
    }

    // 主题/语言等偏好写的是本地存储，运行中的 store 不会自动重读；
    // 重启一次让新偏好和导入数据一起生效。
    if (prefsChanged) {
      uni.showToast({
        title: t('settings.importReloading'),
        icon: 'none',
        duration: 1200,
      });
      setTimeout(() => {
        uni.hideToast();
        restartApp();
      }, 700);
    }
  } catch (error) {
    dataMessage.value = t('settings.importFailed', {
      error: importErrorText(error),
    });
  } finally {
    busy.value = '';
  }
}

async function clearData(): Promise<void> {
  if (busy.value) return;
  const confirmed = await confirmModal({
    title: t('settings.clearDataTitle'),
    content: t('settings.clearDataContent'),
    confirmText: t('settings.clearDataConfirm'),
  });
  if (!confirmed) return;

  busy.value = 'clear';
  dataMessage.value = t('settings.clearingData');
  try {
    const db = await getDatabase();
    const active = await readActiveFocus(db);
    if (active) {
      cancelRestReminder(active.id);
      cancelBreakEnd(active.id);
      cancelFocusLive();
    }
    await resetUserData(db);
    uni.showToast({
      title: t('settings.clearDataDone'),
      icon: 'none',
      duration: 1200,
    });
    // 重启 App 才会重建数据库连接和 Pinia 状态；先主动收起 toast，
    // 否则原生等待框会留在重启后的界面上（它的关闭定时器随旧运行时销毁）。
    setTimeout(() => {
      uni.hideToast();
      restartApp();
    }, 600);
  } catch (error) {
    busy.value = '';
    dataMessage.value = t('settings.clearDataFailed', {
      error: messageOf(error),
    });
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
  void refreshSyncState();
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

onHide(() => {
  clearFocusScrollTimer();
  persistWebDav();
});

onUnmounted(clearFocusScrollTimer);
</script>

<template>
  <view class="ld-page has-tabbar settings-page" :class="theme.themeClass">
    <text class="ld-title">{{ t('settings.title') }}</text>

    <view class="ld-panel study-plan-panel">
      <view class="panel-head">
        <view class="panel-head-main" @click="showPlanHelp = true">
          <text class="ld-panel-title">{{ t('settings.studyPlan') }}</text>
          <text class="help-dot">?</text>
        </view>
        <text v-if="savedHint" class="saved-hint">{{ savedHint }}</text>
      </view>

      <view class="setting-row" @click="openLimit('new')">
        <text class="setting-label">{{ t('settings.newPerDay') }}</text>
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
        <text class="setting-label">{{ t('settings.reviewLimit') }}</text>
        <view class="setting-value">
          <text v-if="settings.reviewLimitAuto" class="setting-tag">{{
            t('settings.auto')
          }}</text>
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
        >{{ t('settings.restoreAuto') }}</text
      >

      <view class="setting-block">
        <text class="setting-label">{{ t('settings.targetRetention') }}</text>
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
      <text class="ld-panel-title">{{ t('settings.contentSection') }}</text>
      <view class="setting-row" @click="openMottos">
        <text class="setting-label">{{ t('settings.mottos') }}</text>
        <view class="setting-value">
          <text class="setting-number">{{
            t('settings.mottosCount', { count: mottoCount })
          }}</text>
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>
      <view class="setting-row" @click="openTags">
        <text class="setting-label">{{ t('settings.tags') }}</text>
        <view class="setting-value">
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>
      <view class="setting-row" @click="openNotes">
        <text class="setting-label">{{ t('note.settings') }}</text>
        <view class="setting-value">
          <view
            class="setting-switch"
            :class="{ 'is-on': notes.enabled }"
            @click.stop="toggleNotes"
          >
            <view class="setting-switch-knob" />
          </view>
        </view>
      </view>
      <view
        class="setting-row"
        @click="questView.setQuadrantEnabled(!questView.quadrantEnabled)"
      >
        <view class="setting-label-group">
          <text class="setting-label">{{ t('settings.quadrant') }}</text>
          <text class="help-dot" @click.stop="showQuadrantHelp = true">?</text>
        </view>
        <view
          class="setting-switch"
          :class="{ 'is-on': questView.quadrantEnabled }"
        >
          <view class="setting-switch-knob" />
        </view>
      </view>
      <view class="setting-row" @click="openReminderSettings">
        <text class="setting-label">{{ t('settings.reminder') }}</text>
        <view class="setting-value">
          <text class="setting-value-text">{{
            t('settings.reminderSystemSettings')
          }}</text>
          <ThemeIcon
            class="setting-chevron"
            name="chevron-right"
            glyph="›"
            :size="14"
            tone="muted"
          />
        </view>
      </view>
    </view>

    <view class="ld-panel">
      <view class="panel-head-main">
        <text class="ld-panel-title">{{ t('settings.reviewSection') }}</text>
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
      <text class="ld-panel-title">{{ t('settings.appearance') }}</text>
      <view class="setting-row" @click="ui.setAdventure(!ui.isAdventure)">
        <text class="setting-label">{{ t('settings.adventureMode') }}</text>
        <view class="setting-switch" :class="{ 'is-on': ui.isAdventure }">
          <view class="setting-switch-knob" />
        </view>
      </view>
      <text class="option-hint">{{ t('settings.adventureHint') }}</text>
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
      <view class="setting-block">
        <text class="setting-label">{{ t('settings.language') }}</text>
        <text class="option-hint">{{ t('settings.languageHint') }}</text>
        <view class="option-list">
          <view
            v-for="item in localeOptions"
            :key="item.value"
            class="option-row"
            :class="{ 'is-active': locale === item.value }"
            @click="changeLocale(item.value)"
          >
            <text class="option-label">{{ item.label }}</text>
            <view class="option-radio" />
          </view>
        </view>
      </view>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">{{ t('settings.data') }}</text>

      <view class="data-stats">
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.task) }}</text>
          <text class="data-label">{{ t('settings.statTasks') }}</text>
        </view>
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.card) }}</text>
          <text class="data-label">{{ t('settings.statCards') }}</text>
        </view>
        <view class="data-stat">
          <text class="data-num">{{ formatCount(stats.review) }}</text>
          <text class="data-label">{{ t('settings.statReviews') }}</text>
        </view>
      </view>

      <view class="data-row">
        <text class="data-row-label">{{ t('settings.storage') }}</text>
        <text class="data-row-value">{{ sizeText }}</text>
      </view>
      <view class="data-row">
        <text class="data-row-label">{{ t('settings.lastBackup') }}</text>
        <text class="data-row-value">{{ lastBackupText }}</text>
      </view>

      <text v-if="dataError" class="setting-error">{{ dataError }}</text>

      <view class="data-actions">
        <PixelButton :disabled="busy !== ''" block @click="exportBackup">
          {{
            busy === 'export'
              ? t('settings.exporting')
              : t('settings.exportFile')
          }}
        </PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="busy !== ''"
          @click="importBackup"
        >
          {{
            busy === 'import'
              ? t('settings.importing')
              : t('settings.importFile')
          }}
        </PixelButton>
      </view>

      <text v-if="dataMessage" class="data-message">{{ dataMessage }}</text>

      <view class="data-danger">
        <PixelButton
          variant="danger"
          block
          :disabled="busy !== ''"
          @click="clearData"
        >
          {{
            busy === 'clear'
              ? t('settings.clearingData')
              : t('settings.clearData')
          }}
        </PixelButton>
      </view>
    </view>

    <view class="ld-panel">
      <text class="ld-panel-title">{{ t('settings.syncTitle') }}</text>
      <text class="sync-hint">{{ t('settings.syncHint') }}</text>

      <view class="sync-field">
        <text class="sync-label">{{ t('settings.syncServer') }}</text>
        <input
          v-model="webdav.server"
          class="sync-input"
          :placeholder="t('settings.syncServerPlaceholder')"
          confirm-type="done"
          @blur="persistWebDav"
        />
      </view>
      <view class="sync-field">
        <text class="sync-label">{{ t('settings.syncUsername') }}</text>
        <input
          v-model="webdav.username"
          class="sync-input"
          confirm-type="done"
          @blur="persistWebDav"
        />
      </view>
      <view class="sync-field">
        <text class="sync-label">{{ t('settings.syncPassword') }}</text>
        <input
          v-model="webdav.password"
          class="sync-input"
          :password="true"
          confirm-type="done"
          @blur="persistWebDav"
        />
      </view>
      <view class="sync-field">
        <text class="sync-label">{{ t('settings.syncFolder') }}</text>
        <input
          v-model="webdav.folder"
          class="sync-input"
          confirm-type="done"
          @blur="persistWebDav"
        />
      </view>
      <view class="sync-field">
        <text class="sync-label">{{ t('settings.syncPassphrase') }}</text>
        <input
          v-model="webdav.passphrase"
          class="sync-input"
          :password="true"
          :placeholder="t('settings.syncPassphrasePlaceholder')"
          confirm-type="done"
          @blur="persistWebDav"
        />
      </view>

      <view class="data-row sync-last">
        <text class="data-row-label">{{ t('settings.syncLast') }}</text>
        <text class="data-row-value">{{ syncLastText }}</text>
      </view>

      <text v-if="syncError" class="setting-error">{{ syncError }}</text>
      <text v-if="syncMessage" class="data-message">{{ syncMessage }}</text>

      <view class="data-actions">
        <PixelButton
          variant="ghost"
          block
          :disabled="
            busy !== '' ||
            syncBusy !== '' ||
            !webdav.username ||
            !webdav.password
          "
          @click="testSync"
        >
          {{
            syncBusy === 'test'
              ? t('settings.syncTesting')
              : t('settings.syncTest')
          }}
        </PixelButton>
        <PixelButton
          block
          :disabled="
            busy !== '' ||
            syncBusy !== '' ||
            !webdav.username ||
            !webdav.password
          "
          @click="syncNow"
        >
          {{
            syncBusy === 'sync' ? t('settings.syncing') : t('settings.syncNow')
          }}
        </PixelButton>
      </view>

      <text class="sync-hint">{{ t('settings.syncHintBottom') }}</text>
    </view>

    <InfoSheet
      :visible="showPlanHelp"
      :title="t('settings.planHelpTitle')"
      @close="showPlanHelp = false"
    >
      <view class="plan-help-block">
        <text class="plan-help-term">{{ t('settings.planHelpNew') }}</text>
        <text class="plan-help-text">{{ dailyHelp }}</text>
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">{{ t('settings.planHelpReview') }}</text>
        <text class="plan-help-text">{{ reviewHelp }}</text>
      </view>
    </InfoSheet>

    <InfoSheet
      :visible="showQuadrantHelp"
      :title="t('settings.quadrantHelpTitle')"
      @close="showQuadrantHelp = false"
    >
      <text class="quadrant-help-desc">{{
        t('settings.quadrantHelpDesc')
      }}</text>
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
        <text class="quadrant-help-chip">{{
          t('settings.quadrantHelpChip')
        }}</text>
      </view>
      <text class="quadrant-help-tip">{{ t('settings.quadrantHelpTip') }}</text>
    </InfoSheet>

    <InfoSheet
      :visible="showReviewHelp"
      :title="t('settings.reviewHelpTitle')"
      @close="showReviewHelp = false"
    >
      <view class="plan-help-block">
        <text class="plan-help-term">{{
          t('settings.reviewHelpButtons')
        }}</text>
        <text class="plan-help-text">{{
          t('settings.reviewHelpButtonsDesc')
        }}</text>
      </view>
      <view class="plan-help-block">
        <text class="plan-help-term">{{
          t('settings.reviewHelpGesture')
        }}</text>
        <text class="plan-help-text">{{
          t('settings.reviewHelpGestureDesc')
        }}</text>
      </view>
    </InfoSheet>

    <NumberDialog
      :visible="limitDialog !== ''"
      :title="
        limitDialog === 'review'
          ? t('settings.limitReviewTitle')
          : t('settings.limitNewTitle')
      "
      :value="limitDialogValue"
      :max="limitDialog === 'review' ? 1000 : 100"
      :unit="t('settings.limitUnit')"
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

.setting-value-text {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-muted);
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

.data-danger {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed var(--ld-line);
}

/* ---------- WebDAV 云同步 ---------- */

.sync-hint {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  line-height: 1.5;
  color: var(--ld-muted);
}

.sync-field {
  margin-top: 12px;
}

.sync-label {
  display: block;
  margin-bottom: 6px;
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}

.sync-input {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  box-sizing: border-box;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
}

.sync-last {
  margin-top: 14px;
}
</style>
