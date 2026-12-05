<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import FocusSetupSheet from '@/components/focus/FocusSetupSheet.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useFocusStore } from '@/stores/focus';
import { useMottoStore } from '@/stores/motto';
import { useQuestStore } from '@/stores/quest';
import { useUiModeStore } from '@/stores/uiMode';
import { completeTask } from '@/data/commands/taskCommands';
import { parseTaskTags } from '@/domain/taskMeta';
import { getDatabase } from '@/platform/db';
import { makeCommandContext } from '@/platform/appContext';
import { focusSceneFor } from '@/platform/focusScene';
import {
  formatClock,
  formatCountdown,
  formatFocusDuration,
  shortenTitle,
  type FocusMode,
} from '@/domain/focus';
import { confirmModal } from '@/utils/confirm';
import { messageOf } from '@/utils/error';

const theme = usePageTheme();
const focus = useFocusStore();
const mottoStore = useMottoStore();
const quest = useQuestStore();
const ui = useUiModeStore();
const { t } = useI18n();
const {
  active,
  running,
  phase,
  isFlow,
  elapsedMs,
  remainingMs,
  overtimeMs,
  suggestedBreak,
  soundOn,
  lastResult,
  lastBreak,
} = storeToRefs(focus);

const setupVisible = ref(false);
const taskDone = ref(false);
const switchVisible = ref(false);

const switchOptions = computed<ActionSheetItem[]>(() =>
  quest.openTasks
    .filter((task) => task.id !== active.value?.taskId)
    .map((task) => ({ key: task.id, label: task.title })),
);

function openSwitch(): void {
  focus.syncNow();
  if (switchOptions.value.length === 0) {
    uni.showToast({ title: t('focus.page.switchEmpty'), icon: 'none' });
    return;
  }
  switchVisible.value = true;
}

async function switchNow(key: string): Promise<void> {
  switchVisible.value = false;
  const task = quest.openTasks.find((item) => item.id === key);
  if (!task) return;
  const ok = await focus.switchTask({
    taskId: task.id,
    taskTitle: task.title,
    tags: parseTaskTags(task.tags),
  });
  if (ok) {
    uni.showToast({
      title: t('focus.page.switchedTo', {
        title: shortenTitle(task.title, 10),
      }),
      icon: 'none',
    });
  }
}

const view = computed<
  'work' | 'flow' | 'break' | 'done' | 'breakDone' | 'empty'
>(() => {
  if (active.value) {
    if (phase.value === 'break') return 'break';
    return isFlow.value ? 'flow' : 'work';
  }
  if (lastBreak.value) return 'breakDone';
  if (lastResult.value) return 'done';
  return 'empty';
});

const motto = computed(() => mottoStore.text);

const scene = computed(() =>
  active.value
    ? focusSceneFor(active.value.id)
    : (lastBreak.value?.scene ??
      lastResult.value?.scene ??
      focusSceneFor(motto.value)),
);

const modeLabel = computed(() => {
  if (!active.value) {
    if (lastBreak.value) return t('focus.page.breakEnded');
    if (lastResult.value) return t('focus.page.focusEnded');
    return t('focus.page.focus');
  }
  if (phase.value === 'break') return t('focus.page.rest');
  if (isFlow.value) return ui.labels.flowMode;
  return active.value.mode === 'countdown'
    ? t('focus.page.countdown')
    : t('focus.page.stopwatch');
});

const displayText = computed(() => {
  if (isFlow.value) return formatClock(overtimeMs.value);
  if (active.value?.mode === 'countdown') {
    return formatCountdown(remainingMs.value);
  }
  if (view.value === 'break') return formatCountdown(remainingMs.value);
  return formatClock(elapsedMs.value);
});

const ringPercent = computed(() => {
  const timer = active.value;
  if (!timer) return 0;
  if (isFlow.value) return 100;
  if (timer.mode === 'countdown') {
    if (timer.plannedMs <= 0) return 0;
    return Math.min(
      100,
      Math.max(0, (remainingMs.value / timer.plannedMs) * 100),
    );
  }
  return ((elapsedMs.value % 60_000) / 60_000) * 100;
});

const TRACK = 'rgba(255, 255, 255, 0.26)';

const ringStyle = computed(() => {
  const percent = ringPercent.value;
  if (percent >= 99.95) return { background: '#ffffff' };
  if (percent <= 0.05) return { background: TRACK };
  const value = percent.toFixed(2);
  return {
    background: `conic-gradient(from -90deg, #ffffff 0 ${value}%, ${TRACK} ${value}% 100%)`,
  };
});

const statusText = computed(() => {
  if (!active.value) return '';
  if (!running.value) return t('focus.page.paused');
  if (phase.value === 'break') return t('focus.page.onBreak');
  if (isFlow.value) return ui.labels.flowing;
  return t('focus.page.running');
});

const metaText = computed(() => {
  if (view.value === 'flow') {
    return t('focus.page.focusProgress', {
      duration: formatFocusDuration(elapsedMs.value),
      flow: ui.labels.flow,
      overtime: formatClock(overtimeMs.value),
    });
  }
  if (view.value === 'break') {
    return t('focus.page.breakPlanned', {
      duration: formatFocusDuration(active.value?.plannedMs ?? 0),
    });
  }
  return '';
});

const currentTitle = computed(() =>
  shortenTitle(
    active.value?.taskTitle ||
      lastBreak.value?.taskTitle ||
      lastResult.value?.taskTitle ||
      t('focus.page.focus'),
    14,
  ),
);

const breakOfferText = computed(() =>
  formatFocusDuration(suggestedBreak.value),
);

const resultBreakText = computed(() =>
  formatFocusDuration(
    lastResult.value?.suggestedBreakMs || suggestedBreak.value,
  ),
);

async function prepare(): Promise<void> {
  await focus.init();
  focus.syncNow();
  if (!active.value && !lastResult.value && !lastBreak.value) {
    setupVisible.value = true;
  }
  taskDone.value = false;
  void quest.init({ skipIfFresh: true });
  syncKeepScreen();
}

onLoad(() => {
  void prepare();
});

onShow(() => {
  focus.syncNow();
  syncKeepScreen();
});

onHide(() => {
  setKeepScreen(false);
});

onUnload(() => {
  setKeepScreen(false);
});

function setKeepScreen(value: boolean): void {
  try {
    uni.setKeepScreenOn({ keepScreenOn: value, fail: () => undefined });
  } catch {
    // H5 不支持时忽略
  }
}

function syncKeepScreen(): void {
  setKeepScreen(Boolean(active.value && running.value));
}

watch(running, () => syncKeepScreen());

function togglePause(): void {
  if (running.value) focus.pause();
  else focus.resume();
}

async function askStop(): Promise<void> {
  if (!active.value) return;
  const overtime =
    overtimeMs.value > 0
      ? t('focus.page.overtimeNote', {
          flow: ui.labels.flow,
          time: formatClock(overtimeMs.value),
        })
      : '';
  const confirmed = await confirmModal({
    title: t('focus.page.endFocusTitle'),
    content: t('focus.page.endFocusContent', {
      duration: formatFocusDuration(elapsedMs.value),
      overtime,
    }),
    confirmText: t('focus.page.end'),
  });
  if (!confirmed) return;
  await focus.finishWork('manual');
}

async function askEndBreak(): Promise<void> {
  if (!active.value) return;
  const confirmed = await confirmModal({
    title: t('focus.page.endBreakTitle'),
    content: t('focus.page.endBreakContent', {
      duration: formatFocusDuration(elapsedMs.value),
    }),
    confirmText: t('focus.page.endBreak'),
  });
  if (!confirmed) return;
  await focus.skipBreak();
}

async function takeBreak(): Promise<void> {
  const ok = await focus.startBreak();
  if (!ok) {
    uni.showToast({ title: t('focus.page.cannotRestNow'), icon: 'none' });
  }
}

function again(): void {
  setupVisible.value = true;
}

async function startAgain(payload: {
  mode: FocusMode;
  minutes: number;
}): Promise<void> {
  const context = lastResult.value ?? lastBreak.value;
  const plannedMs = payload.mode === 'countdown' ? payload.minutes * 60_000 : 0;
  const started = await focus.start({
    taskId: context?.taskId ?? null,
    taskTitle: context?.taskTitle || t('focus.page.focus'),
    tags: context?.tags ?? [],
    mode: payload.mode,
    plannedMs,
  });
  if (started) {
    setupVisible.value = false;
    taskDone.value = false;
  } else {
    uni.showToast({ title: t('focus.page.alreadyFocusing'), icon: 'none' });
  }
}

function toggleSound(): void {
  const enabled = focus.toggleSound();
  uni.showToast({
    title: enabled ? t('focus.page.soundOn') : t('focus.page.soundOff'),
    icon: 'none',
  });
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.switchTab({ url: '/pages/quest/index' }),
  });
}

async function completeNow(): Promise<void> {
  const info = lastResult.value;
  if (!info?.taskId || taskDone.value) return;
  try {
    const db = await getDatabase();
    const result = await completeTask(db, makeCommandContext(), {
      taskId: info.taskId,
    });
    if (result.status === 'completed') {
      taskDone.value = true;
      uni.showToast({ title: ui.labels.doneToast(result.xp), icon: 'none' });
    } else if (result.status === 'already') {
      taskDone.value = true;
    } else if (result.status === 'not_due') {
      uni.showToast({ title: t('focus.page.taskNotStarted'), icon: 'none' });
    }
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}
</script>

<template>
  <view
    class="focus-page"
    :class="[theme.themeClass, { 'is-paused': active && !running }]"
  >
    <image class="focus-bg" :src="scene" mode="aspectFill" />
    <view class="focus-scrim" />

    <view class="focus-content">
      <view class="focus-top">
        <view class="focus-topbar">
          <text v-if="view === 'flow'" class="focus-mode focus-mode-flow">{{
            ui.labels.flowShort
          }}</text>
          <text v-else class="focus-mode">{{ modeLabel }}</text>
        </view>

        <view class="focus-quote">
          <text class="focus-quote-mark">“</text>
          <text class="focus-quote-text">{{ motto }}</text>
        </view>
      </view>

      <template v-if="view === 'work' || view === 'flow' || view === 'break'">
        <view class="focus-body">
          <view class="focus-ring-wrap">
            <view
              class="focus-ring"
              :class="{ 'is-flow': view === 'flow' }"
              :style="ringStyle"
            />
            <view class="focus-time-wrap">
              <text class="focus-time">{{ displayText }}</text>
              <text v-if="view === 'flow'" class="focus-flow-label">{{
                ui.labels.flowShort
              }}</text>
            </view>
          </view>

          <text class="focus-task">{{ currentTitle }}</text>
          <text class="focus-status">{{ statusText }}</text>
          <text v-if="metaText" class="focus-meta">{{ metaText }}</text>
        </view>

        <view class="focus-bottom">
          <view
            v-if="view === 'flow' && suggestedBreak > 0"
            class="focus-break-offer"
            @click="takeBreak"
          >
            <text class="focus-break-offer-text">{{
              t('focus.page.restLabel', { duration: breakOfferText })
            }}</text>
          </view>

          <view class="focus-actions">
            <view
              v-if="view === 'work' || view === 'flow'"
              class="focus-btn focus-switch"
              :aria-label="t('focus.page.switchTask')"
              @click="openSwitch"
            >
              <text class="focus-switch-glyph">⇄</text>
            </view>
            <view class="focus-btn" @click="togglePause">
              <view v-if="running" class="focus-pause-icon">
                <view class="focus-pause-bar" />
                <view class="focus-pause-bar" />
              </view>
              <view v-else class="focus-play-icon" />
              <PixelIcon
                class="focus-pixel"
                :name="running ? 'pause' : 'play'"
                :size="20"
                tone="current"
              />
            </view>
            <view
              class="focus-btn"
              @click="view === 'break' ? askEndBreak() : askStop()"
            >
              <view class="focus-stop-icon" />
              <PixelIcon
                class="focus-pixel"
                name="stop"
                :size="18"
                tone="current"
              />
            </view>
            <view
              class="focus-btn"
              :class="{ 'is-off': !soundOn }"
              @click="toggleSound"
            >
              <view class="focus-eq-icon">
                <view class="focus-eq-bar is-1" />
                <view class="focus-eq-bar is-2" />
                <view class="focus-eq-bar is-3" />
                <view class="focus-eq-bar is-4" />
              </view>
              <PixelIcon
                class="focus-pixel"
                name="volume"
                :size="20"
                tone="current"
              />
            </view>
          </view>
          <view class="focus-down" @click="goBack">
            <view class="focus-down-icon" />
            <PixelIcon
              class="focus-pixel"
              name="chevron-down"
              :size="16"
              tone="current"
            />
          </view>
        </view>
      </template>

      <template v-else-if="view === 'done'">
        <view class="focus-body focus-result-body">
          <text class="focus-result-label">{{
            t('focus.page.roundEnded')
          }}</text>
          <text class="focus-result-time">{{
            formatFocusDuration(lastResult?.durationMs ?? 0)
          }}</text>
          <text
            v-if="(lastResult?.overtimeMs ?? 0) > 0"
            class="focus-result-overtime"
            >{{
              ui.labels.flowResult(
                formatFocusDuration(lastResult?.overtimeMs ?? 0),
              )
            }}</text
          >
          <text
            v-if="ui.showXp && (lastResult?.xp ?? 0) > 0"
            class="focus-result-xp"
            >+{{ lastResult?.xp }} XP</text
          >
          <text v-else-if="!lastResult?.recorded" class="focus-result-note">{{
            t('focus.page.underOneMinute')
          }}</text>
          <text v-else-if="ui.showXp" class="focus-result-note">{{
            t('focus.page.noFocusXp')
          }}</text>
          <text class="focus-task focus-result-task">{{
            (lastResult?.taskTitles ?? []).length > 1
              ? t('focus.page.taskTrail', {
                  titles: (lastResult?.taskTitles ?? []).join(' · '),
                })
              : lastResult?.taskTitle
          }}</text>
        </view>

        <view class="focus-bottom focus-result-actions">
          <view
            v-if="suggestedBreak > 0"
            class="focus-action is-primary"
            @click="takeBreak"
            >{{
              t('focus.page.restLabel', { duration: resultBreakText })
            }}</view
          >
          <view
            class="focus-action"
            :class="{ 'is-primary': suggestedBreak <= 0 }"
            @click="again"
            >{{ t('focus.page.again') }}</view
          >
          <view
            v-if="lastResult?.taskId && !taskDone"
            class="focus-action"
            @click="completeNow"
            >{{ t('focus.page.completeTask') }}</view
          >
          <view v-else-if="taskDone" class="focus-action is-disabled">{{
            t('focus.page.taskDone')
          }}</view>
          <view class="focus-action" @click="goBack">{{
            ui.labels.backToTasks
          }}</view>
        </view>
      </template>

      <template v-else-if="view === 'breakDone'">
        <view class="focus-body focus-result-body">
          <text class="focus-result-label">{{
            t('focus.page.breakEnded')
          }}</text>
          <text class="focus-result-time">{{
            formatFocusDuration(lastBreak?.durationMs ?? 0)
          }}</text>
          <text class="focus-result-note">{{
            lastBreak?.completed
              ? t('focus.page.restDone')
              : t('focus.page.restEndedEarly')
          }}</text>
          <text class="focus-task focus-result-task">{{
            lastBreak?.taskTitle
          }}</text>
        </view>

        <view class="focus-bottom focus-result-actions">
          <view class="focus-action is-primary" @click="again">{{
            t('focus.page.continueFocus')
          }}</view>
          <view class="focus-action" @click="goBack">{{
            ui.labels.backToTasks
          }}</view>
        </view>
      </template>

      <view v-else class="focus-body focus-empty">
        <text class="focus-empty-text">{{ t('focus.page.noActive') }}</text>
        <view class="focus-action is-primary" @click="setupVisible = true">{{
          t('focus.page.startFocus')
        }}</view>
      </view>
    </view>

    <FocusSetupSheet
      :visible="setupVisible"
      @close="setupVisible = false"
      @start="startAgain"
    />

    <ActionSheet
      :visible="switchVisible"
      :items="switchOptions"
      :title="t('focus.page.switchTitle')"
      scroll
      :max-list-height="360"
      @select="switchNow"
      @close="switchVisible = false"
    />
  </view>
</template>

<style scoped>
.focus-page {
  position: relative;
  width: 100%;
  max-width: 560px;
  min-height: 100vh;
  margin-right: auto;
  margin-left: auto;
  overflow: hidden;
  color: #ffffff;
  background-color: #111722;
}

.focus-bg {
  position: fixed;
  top: 0;
  left: 50%;
  z-index: 0;
  width: 100vw;
  max-width: 560px;
  height: 100vh;
  transform: translateX(-50%);
}

.focus-scrim {
  position: fixed;
  top: 0;
  left: 50%;
  z-index: 1;
  width: 100vw;
  max-width: 560px;
  height: 100vh;
  transform: translateX(-50%);
  background-image:
    radial-gradient(
      120% 70% at 50% 42%,
      rgba(8, 12, 20, 0) 0%,
      rgba(8, 12, 20, 0.18) 100%
    ),
    linear-gradient(
      180deg,
      rgba(8, 12, 20, 0.52) 0%,
      rgba(8, 12, 20, 0.16) 30%,
      rgba(8, 12, 20, 0.06) 55%,
      rgba(8, 12, 20, 0.62) 100%
    );
  pointer-events: none;
}

.focus-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: calc(env(safe-area-inset-top) + 10px) 20px
    calc(env(safe-area-inset-bottom) + 14px);
}

.focus-topbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 36px;
}

.focus-mode {
  padding: 5px 11px;
  font-size: var(--ld-fs-note);
  letter-spacing: 1px;
  color: rgba(255, 255, 255, 0.78);
  background-color: rgba(16, 20, 30, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.focus-mode-flow {
  color: #151a24;
  background-color: rgba(255, 255, 255, 0.9);
  border-color: rgba(255, 255, 255, 0.9);
}

.focus-quote {
  max-width: 88%;
  margin-top: 30px;
  padding-left: 4px;
}

.focus-quote-mark {
  display: block;
  height: 30px;
  font-family: 'Noto Sans SC', 'PingFang SC', serif;
  font-size: var(--ld-fs-timer);
  line-height: 0.62;
  color: rgba(255, 255, 255, 0.92);
}

.focus-quote-text {
  display: block;
  margin-top: 2px;
  padding-left: 6px;
  font-size: var(--ld-fs-number);
  font-weight: 400;
  line-height: 1.55;
  color: rgba(255, 255, 255, 0.95);
}

.focus-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-bottom: 8px;
}

.focus-ring-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 232px;
  height: 232px;
}

.focus-ring {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  border-radius: 50%;
  -webkit-mask: radial-gradient(
    farthest-side,
    transparent calc(100% - 3.5px),
    #000 calc(100% - 2.5px)
  );
  mask: radial-gradient(
    farthest-side,
    transparent calc(100% - 3.5px),
    #000 calc(100% - 2.5px)
  );
}

.is-paused .focus-ring {
  opacity: 0.55;
}

.focus-time-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.focus-time {
  font-size: var(--ld-fs-timer);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 1px;
  color: #ffffff;
}

.focus-flow-label {
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  letter-spacing: 4px;
  color: rgba(255, 255, 255, 0.7);
}

.focus-task {
  max-width: 90%;
  margin-top: 46px;
  overflow: hidden;
  font-size: var(--ld-fs-number);
  font-weight: 700;
  line-height: 1.45;
  text-align: center;
  color: #ffffff;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}

.focus-status {
  margin-top: 8px;
  font-size: var(--ld-fs-caption);
  letter-spacing: 3px;
  color: rgba(255, 255, 255, 0.7);
}

.focus-meta {
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  color: rgba(255, 255, 255, 0.62);
}

.focus-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 14px;
}

.focus-break-offer {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 42px;
  margin-bottom: 18px;
  padding: 0 22px;
  color: #151a24;
  background-color: #ffffff;
  border-radius: 999px;
  box-shadow: 0 8px 20px rgba(8, 12, 20, 0.22);
}

.focus-break-offer-text {
  font-size: var(--ld-fs-body);
  font-weight: 600;
}

.focus-actions {
  display: flex;
  gap: 22px;
  align-items: center;
  justify-content: center;
}

.focus-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  background-color: rgba(16, 20, 30, 0.32);
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 20px;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.focus-btn:active {
  background-color: rgba(16, 20, 30, 0.5);
}

.focus-btn.is-off {
  opacity: 0.45;
}

.focus-switch-glyph {
  font-family: 'Noto Sans SC', 'PingFang SC', sans-serif;
  font-size: var(--ld-fs-number);
  line-height: 1;
  color: #ffffff;
}

.focus-pause-icon {
  display: flex;
  gap: 6px;
}

.focus-pause-bar {
  width: 4px;
  height: 20px;
  background-color: #ffffff;
  border-radius: 1px;
}

.focus-play-icon {
  width: 0;
  height: 0;
  margin-left: 5px;
  border-top: 10px solid transparent;
  border-bottom: 10px solid transparent;
  border-left: 15px solid #ffffff;
}

.focus-stop-icon {
  width: 17px;
  height: 17px;
  background-color: #ffffff;
  border-radius: 2px;
}

.focus-eq-icon {
  display: flex;
  gap: 3px;
  align-items: center;
  justify-content: center;
  height: 20px;
}

.focus-eq-bar {
  width: 3px;
  background-color: #ffffff;
  border-radius: 2px;
}

.focus-eq-bar.is-1 {
  height: 8px;
}

.focus-eq-bar.is-2 {
  height: 18px;
}

.focus-eq-bar.is-3 {
  height: 12px;
}

.focus-eq-bar.is-4 {
  height: 16px;
}

.focus-down {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 40px;
  margin-top: 12px;
}

.focus-down-icon {
  width: 12px;
  height: 12px;
  transform: rotate(45deg) translate(-2px, -2px);
  border-right: 2px solid rgba(255, 255, 255, 0.8);
  border-bottom: 2px solid rgba(255, 255, 255, 0.8);
}

.focus-pixel {
  display: none;
  color: #ffffff;
}

.theme-paper .focus-pause-icon,
.theme-paper .focus-play-icon,
.theme-paper .focus-stop-icon,
.theme-paper .focus-eq-icon,
.theme-paper .focus-down-icon {
  display: none;
}

.theme-paper .focus-pixel {
  display: block;
}

.focus-result-body {
  padding-bottom: 4px;
}

.focus-result-label {
  font-size: var(--ld-fs-caption);
  letter-spacing: 4px;
  color: rgba(255, 255, 255, 0.7);
}

.focus-result-time {
  margin-top: 8px;
  font-size: var(--ld-fs-timer);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
}

.focus-result-overtime {
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  letter-spacing: 1px;
  color: rgba(255, 255, 255, 0.68);
}

.focus-result-xp {
  margin-top: 8px;
  font-size: var(--ld-fs-section);
  font-weight: 700;
  color: #ffffff;
}

.focus-result-note {
  max-width: 86%;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  line-height: 1.6;
  text-align: center;
  color: rgba(255, 255, 255, 0.66);
}

.focus-result-task {
  margin-top: 22px;
  font-size: var(--ld-fs-section);
  font-weight: 400;
  color: rgba(255, 255, 255, 0.82);
}

.focus-result-actions {
  gap: 10px;
  padding-top: 0;
}

.focus-action {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 48px;
  font-size: var(--ld-fs-body);
  color: #ffffff;
  background-color: rgba(16, 20, 30, 0.32);
  border: 1px solid rgba(255, 255, 255, 0.34);
  border-radius: 999px;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.focus-action.is-primary {
  font-weight: 600;
  color: #151a24;
  background-color: #ffffff;
  border-color: #ffffff;
}

.focus-action.is-disabled {
  opacity: 0.5;
}

.focus-empty {
  gap: 0;
}

.focus-empty-text {
  margin-bottom: 20px;
  font-size: var(--ld-fs-body);
  color: rgba(255, 255, 255, 0.72);
}

.focus-empty .focus-action {
  width: 220px;
}

@media (max-width: 380px) {
  .focus-ring-wrap {
    width: 202px;
    height: 202px;
  }

  .focus-actions {
    gap: 12px;
  }

  .focus-btn {
    width: 56px;
    height: 56px;
    border-radius: 18px;
  }
}

@media (max-height: 760px) {
  .focus-quote {
    margin-top: 16px;
  }

  .focus-ring-wrap {
    width: 200px;
    height: 200px;
  }

  .focus-task {
    margin-top: 30px;
  }

  .focus-bottom {
    padding-top: 6px;
  }

  .focus-down {
    margin-top: 4px;
  }
}
</style>
