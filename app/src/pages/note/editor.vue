<script setup lang="ts">
import {
  computed,
  getCurrentInstance,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue';
import {
  onBackPress,
  onLoad,
  onReady,
  onShow,
  onUnload,
} from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import ThemeIcon from '@/components/ThemeIcon.vue';
import NoteDrawPad from '@/components/note/NoteDrawPad.vue';
import { useNoteStore } from '@/stores/note';
import { usePageTheme } from '@/composables/usePageTheme';
import { NOTE_COLORS, noteColorSpec, type NoteColor } from '@/domain/note';
import {
  normalizeNoteHtmlForSave,
  noteHtmlToEditorHtml,
} from '@/utils/noteHtml';
import { pickImageAsDataUrl } from '@/platform/image';
import { confirmModal } from '@/utils/confirm';
import { navigateBackOr } from '@/utils/navigation';

defineOptions({ name: 'NoteEditorPage' });

const theme = usePageTheme();
const store = useNoteStore();
const { t } = useI18n();
const instance = getCurrentInstance();

const noteId = ref('');
const note = computed(
  () => store.notes.find((item) => item.id === noteId.value) ?? null,
);
const spec = computed(() => noteColorSpec(note.value?.color));
const drawOpen = ref(false);
const paletteOpen = ref(false);
const activeSize = ref('3');
/** 编辑器当前是否处于输入状态；没有光标时点格式按钮不应该把键盘唤起来。 */
const editorFocused = ref(false);
/** App 端软键盘是否打开；收起后延迟 300ms 再清，避免点工具栏瞬间的 blur 抢先。 */
const keyboardOpen = ref(false);
/** 通知 renderjs 图片浮层重新绑定编辑器 DOM。 */
const imageSync = ref(0);
const activeFormats = ref({
  bold: false,
  italic: false,
  underline: false,
  strike: false,
});

type FormatKey = 'bold' | 'italic' | 'underline' | 'strike';

const sizeOptions = computed(() => [
  { key: '2', label: t('note.fontSizeSmall'), value: '14px' },
  { key: '3', label: t('note.fontSizeMedium'), value: '16px' },
  { key: '5', label: t('note.fontSizeLarge'), value: '22px' },
]);

const activeSizeIndex = computed(() =>
  Math.max(
    0,
    sizeOptions.value.findIndex((option) => option.key === activeSize.value),
  ),
);

const sizeFill = computed(() => `${activeSizeIndex.value * 50}%`);

const activeSizeLabel = computed(
  () => sizeOptions.value[activeSizeIndex.value]?.label ?? '',
);

let keyboardCloseTimer: ReturnType<typeof setTimeout> | undefined;

function onKeyboardHeightChange(res: { height: number }): void {
  const height = Math.max(0, Number(res?.height) || 0);
  if (keyboardCloseTimer) {
    clearTimeout(keyboardCloseTimer);
    keyboardCloseTimer = undefined;
  }
  if (height > 0) {
    keyboardOpen.value = true;
    markTyping();
    return;
  }
  keyboardCloseTimer = setTimeout(() => {
    keyboardCloseTimer = undefined;
    keyboardOpen.value = false;
  }, 300);
}

/** 最近一次确认在输入的时间：点工具栏的瞬间可能先触发 blur，留一个短暂的宽限窗口。 */
let lastTypingAt = 0;
function markTyping(): void {
  lastTypingAt = Date.now();
}

onMounted(() => {
  // #ifdef APP-PLUS
  (uni as any).onKeyboardHeightChange?.(onKeyboardHeightChange);
  // #endif
});

onUnmounted(() => {
  if (keyboardCloseTimer) clearTimeout(keyboardCloseTimer);
  // #ifdef APP-PLUS
  (uni as any).offKeyboardHeightChange?.(onKeyboardHeightChange);
  // #endif
});

/**
 * 格式按钮只能在真正输入时生效。
 * editor 的 focus 事件在部分基座不上报，所以再结合软键盘是否打开判断；
 * 非 App 没有软键盘，直接放行。
 */
function canFormat(): boolean {
  // #ifdef APP-PLUS
  return (
    editorFocused.value ||
    keyboardOpen.value ||
    Date.now() - lastTypingAt < 1500
  );
  // #endif
  return true;
}

let editorCtx: UniApp.EditorContext | null = null;
let initializing = true;
/** 正文是否已经写进编辑器；没写完前绝不能读空内容回存，否则会清掉原便签。 */
let hydrated = false;
/** 用户是否真的改过正文；用于区分「用户清空」和「编辑器还没载入」。 */
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function readQuery(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function goBack(): void {
  navigateBackOr({ url: '/pages/note/index' });
}

async function loadContext(): Promise<void> {
  await new Promise<void>((resolve) => {
    uni
      .createSelectorQuery()
      .in(instance?.proxy as never)
      .select('#note-editor')
      .context((result: { context?: UniApp.EditorContext }) => {
        editorCtx = result?.context ?? null;
        resolve();
      })
      .exec();
  });
  tryInitEditor();
}

function initialSizeOf(html: string): string {
  if (/<font[^>]*\bsize=["']?2/i.test(html) || /ql-size-small/i.test(html)) {
    return '2';
  }
  if (
    /<font[^>]*\bsize=["']?5/i.test(html) ||
    /ql-size-(large|huge)/i.test(html)
  ) {
    return '5';
  }
  return '3';
}

function tryInitEditor(): void {
  if (!editorCtx || hydrated || !note.value) return;
  const html = noteHtmlToEditorHtml(note.value.content ?? '');
  activeSize.value = initialSizeOf(note.value.content ?? '');
  if (!html) {
    hydrated = true;
    initializing = false;
    return;
  }
  initializing = true;
  editorCtx.setContents({
    html,
    success: () => {
      hydrated = true;
      initializing = false;
    },
    fail: () => {
      // 不要标记 hydrated：下次（onShow/重试）还要继续尝试写入原正文
      initializing = false;
    },
  });
}

// App 上 store.load() 可能晚于 editor ready，正文到达后再写一次。
watch(
  () => note.value?.id,
  () => tryInitEditor(),
);

function onEditorReady(): void {
  void loadContext();
}

function scheduleSave(): void {
  if (!hydrated || initializing) return;
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushContent, 420);
}

function flushContent(): void {
  if (!editorCtx || !noteId.value) return;
  const stored = String(note.value?.content ?? '').trim();
  // 没能把原正文写进编辑器时读到的空内容不可信：直接放弃，不能覆盖已有便签。
  if (!hydrated && stored) return;
  editorCtx.getContents({
    success: (result) => {
      const html = normalizeNoteHtmlForSave(result.html);
      // 兜底：编辑器异常给回空内容，但用户没编辑过且原便签有内容，不当成清空。
      if (!html && !dirty && stored) return;
      store.setContent(noteId.value, html);
    },
  });
}

function onEditorFocus(): void {
  editorFocused.value = true;
  markTyping();
}

function onEditorBlur(): void {
  editorFocused.value = false;
}

/** renderjs 里拖拽图片边缘结束后回调：把新宽度写回便签。 */
function onImageResized(): void {
  dirty = true;
  flushContent();
}

function onInput(): void {
  markTyping();
  scheduleSave();
}

function toggleFormat(name: FormatKey): void {
  if (!editorCtx || !canFormat()) return;
  activeFormats.value = {
    ...activeFormats.value,
    [name]: !activeFormats.value[name],
  };
  (editorCtx.format as unknown as (n: string, v?: string) => void)(name);
  scheduleSave();
}

function applySize(option: { key: string; value: string }): void {
  if (!editorCtx || !canFormat()) return;
  activeSize.value = option.key;
  (editorCtx.format as unknown as (n: string, v?: string) => void)(
    'fontSize',
    option.value,
  );
  scheduleSave();
}

function insertCurrentTime(): void {
  if (!editorCtx || !canFormat()) return;
  const now = new Date();
  const pad = (part: number): string => String(part).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate(),
  )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  editorCtx.insertText({ text: stamp });
  scheduleSave();
}

function insertImageWithFallback(src: string, width = '86%'): void {
  if (!editorCtx) return;
  editorCtx.insertImage({
    src,
    width,
    fail: () => {
      // 部分 WebView 不接受 data URL 走 insertImage 时，退回整篇重设。
      editorCtx?.getContents({
        success: (result) => {
          const pixelWidth =
            typeof width === 'string' && width.endsWith('px')
              ? Number.parseInt(width, 10)
              : 240;
          editorCtx?.setContents({
            html: `${result.html}<div><img src="${src}" width="${pixelWidth}"></div>`,
          });
        },
      });
    },
  });
  scheduleSave();
}

async function pickImage(): Promise<void> {
  hideKeyboard();
  pageBusy.value = true;
  try {
    const src = await pickImageAsDataUrl();
    if (!src || !editorCtx) return;
    insertImageWithFallback(src);
  } catch {
    uni.showToast({ title: t('note.imageTooLarge'), icon: 'none' });
  } finally {
    pageBusy.value = false;
  }
}

/** 打开画板前先把键盘收掉，否则全屏画板下面会压着一块键盘。 */
function openDraw(): void {
  hideKeyboard();
  drawOpen.value = true;
}

function hideKeyboard(): void {
  // editorCtx.blur() 先把光标移出编辑器，否则隐藏键盘后 WebView 重新获得焦点时键盘还会弹回来。
  try {
    editorCtx?.blur();
  } catch {
    // 编辑器尚未就绪时忽略
  }
  try {
    uni.hideKeyboard();
  } catch {
    // 非 App / H5 没有软键盘时忽略
  }
}

function insertDrawing(payload: {
  dataUrl: string;
  width: number;
  height: number;
}): void {
  if (!editorCtx) return;
  const width = Math.min(320, Math.max(40, payload.width));
  insertImageWithFallback(payload.dataUrl, `${width}px`);
}

function applyColor(color: NoteColor): void {
  paletteOpen.value = false;
  if (!note.value) return;
  void store.setColor(note.value.id, color);
}

async function removeNote(): Promise<void> {
  const target = note.value;
  if (!target) return;
  const confirmed = await confirmModal({
    title: t('note.deleteTitle'),
    content: t('note.deleteBody'),
    confirmText: t('common.delete'),
  });
  if (!confirmed) return;
  flushContent();
  await store.flushNote(target.id);
  await store.removeNote(target.id);
  goBack();
}

async function close(): Promise<void> {
  flushContent();
  await store.flushNote(noteId.value);
  goBack();
}

const pageBusy = ref(false);

onLoad(async (query) => {
  noteId.value = readQuery(query?.id);
  await store.load();
  if (!note.value) {
    uni.showToast({ title: t('note.notFound'), icon: 'none' });
    setTimeout(goBack, 300);
    return;
  }
  store.selectNote(noteId.value);
});

onReady(() => {
  void loadContext();
  imageSync.value += 1;
  // note 已加载但 editor 上下文晚于 ready 时，再补一次初始化。
  setTimeout(tryInitEditor, 120);
  setTimeout(tryInitEditor, 600);
});

onShow(() => {
  // 从后台回到编辑器时再试一次，避免首帧时 store 还没就绪。
  tryInitEditor();
});

onUnload(() => {
  if (saveTimer) clearTimeout(saveTimer);
  flushContent();
  void store.flushNote(noteId.value);
});

onBackPress(() => {
  // 系统返回键也要先落一次正文，避免最后一段输入丢失。
  flushContent();
  void store.flushNote(noteId.value);
  return false;
});
</script>

<script module="noteImageEditor" lang="renderjs">
/**
 * 便签编辑器的图片浮层增强（视图层）。
 *
 * 编辑器自带 quill-image-resize 的四个角手柄，但它：
 * 1. 只在图片被点击时定位一次，页面滚动/键盘收起后边框会和图片错位；
 * 2. 只有角手柄，边框本身不能拖。
 *
 * 这里不替换它，只做三件事：滚动/尺寸变化时重新对齐浮层、点浮层外时收起、
 * 给四条边补上拖动条（改 img.width，高度按比例）。
 */
export default {
  data() {
    return {
      editor: null,
      container: null,
      image: null,
      overlay: null,
      resizing: null,
      retryTimer: 0,
      viewportTimer: 0,
    };
  },
  mounted() {
    this.cleaned = false;
    this.onDocumentClick = (event) => this.handleDocumentClick(event);
    this.onWindowScroll = () => this.sync();
    this.onWindowResize = () => this.handleViewportChange();
    this.onEditorClick = (event) => this.handleEditorClick(event);
    document.addEventListener('click', this.onDocumentClick, true);
    window.addEventListener('scroll', this.onWindowScroll, true);
    window.addEventListener('resize', this.onWindowResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onWindowResize);
      window.visualViewport.addEventListener('scroll', this.onWindowScroll);
    }
    this.retryTimer = setInterval(() => {
      if (this.bindEditor()) {
        clearInterval(this.retryTimer);
        this.retryTimer = 0;
      }
    }, 200);
    this.bindEditor();
  },
  beforeUnmount() {
    this.cleanup();
  },
  beforeDestroy() {
    this.cleanup();
  },
  methods: {
    /** 逻辑层通过 :change:overlay-sync 触发，编辑器 ready 后再尝试绑定一次。 */
    refresh() {
      this.bindEditor();
      this.ensureOverlay();
      this.sync();
    },
    /** 键盘弹出/收起时收起图片浮层，避免它悬在已经变化的页面上。 */
    onKeyboardChange() {
      this.hideOverlay();
    },
    cleanup() {
      if (this.cleaned) return;
      this.cleaned = true;
      if (this.retryTimer) clearInterval(this.retryTimer);
      if (this.viewportTimer) clearTimeout(this.viewportTimer);
      document.removeEventListener('click', this.onDocumentClick, true);
      window.removeEventListener('scroll', this.onWindowScroll, true);
      window.removeEventListener('resize', this.onWindowResize);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', this.onWindowResize);
        window.visualViewport.removeEventListener('scroll', this.onWindowScroll);
      }
      if (this.editor) {
        this.editor.removeEventListener('click', this.onEditorClick, true);
      }
      if (this.observer) this.observer.disconnect();
      if (this.sizeObserver) this.sizeObserver.disconnect();
      this.stopResize();
      this.removeOverlay();
    },
    bindEditor() {
      if (this.editor && this.editor.isConnected) return true;
      const editor = document.querySelector('.editor-body .ql-editor');
      const container = editor && editor.closest('.ql-container');
      if (!editor || !container) return false;
      this.editor = editor;
      this.container = container;
      editor.addEventListener('click', this.onEditorClick, true);
      if (typeof MutationObserver !== 'undefined') {
        this.observer = new MutationObserver(() => {
          this.ensureOverlay();
          this.sync();
        });
        this.observer.observe(container, { childList: true, subtree: true });
      }
      if (typeof ResizeObserver !== 'undefined') {
        this.sizeObserver = new ResizeObserver(() => this.sync());
        this.sizeObserver.observe(container);
      }
      return true;
    },
    handleEditorClick(event) {
      const target = event.target;
      if (!target || target.tagName !== 'IMG') return;
      this.image = target;
      setTimeout(() => {
        this.ensureOverlay();
        this.sync();
      }, 30);
    },
    handleDocumentClick(event) {
      if (!this.image) return;
      const target = event.target;
      if (target === this.image) return;
      if (this.overlay && this.overlay.contains(target)) return;
      if (target && target.tagName === 'IMG') return;
      this.hideOverlay();
    },
    ensureOverlay() {
      if (!this.container) return;
      const overlay = this.container.querySelector('.ql-image-overlay');
      if (!overlay) return;
      this.overlay = overlay;
      if (overlay.dataset.noteEdge === '1') return;
      overlay.dataset.noteEdge = '1';
      ['n', 's', 'e', 'w'].forEach((dir) => this.addEdgeHandle(overlay, dir));
    },
    addEdgeHandle(overlay, dir) {
      const handle = document.createElement('div');
      handle.setAttribute('data-note-edge', dir);
      handle.style.position = 'absolute';
      handle.style.zIndex = '6';
      handle.style.pointerEvents = 'auto';
      handle.style.touchAction = 'none';
      if (dir === 'e' || dir === 'w') {
        handle.style.top = '28px';
        handle.style.bottom = '28px';
        handle.style.width = '16px';
        handle.style[dir === 'e' ? 'right' : 'left'] = '-8px';
        handle.style.cursor = 'ew-resize';
      } else {
        handle.style.left = '24px';
        handle.style.right = '24px';
        handle.style.height = '16px';
        handle.style[dir === 's' ? 'bottom' : 'top'] = '-8px';
        handle.style.cursor = 'ns-resize';
      }
      const grip = document.createElement('div');
      grip.style.position = 'absolute';
      grip.style.left = '50%';
      grip.style.top = '50%';
      grip.style.transform = 'translate(-50%, -50%)';
      grip.style.background = 'currentColor';
      grip.style.opacity = '0.45';
      grip.style.borderRadius = '2px';
      if (dir === 'e' || dir === 'w') {
        grip.style.width = '3px';
        grip.style.height = '14px';
      } else {
        grip.style.width = '14px';
        grip.style.height = '3px';
      }
      handle.appendChild(grip);
      handle.addEventListener('pointerdown', (event) =>
        this.startResize(event, dir),
      );
      overlay.appendChild(handle);
    },
    startResize(event, dir) {
      if (!this.image || !this.editor) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = this.image.getBoundingClientRect();
      const maxWidth = Math.max(
        48,
        Math.min(4096, this.editor.clientWidth - 2),
      );
      this.resizing = {
        dir,
        startX: event.clientX,
        startY: event.clientY,
        width: rect.width,
        height: rect.height || 1,
        ratio: rect.width / Math.max(1, rect.height),
        maxWidth,
      };
      this.onResizeMove = (moveEvent) => this.handleResizeMove(moveEvent);
      this.onResizeEnd = () => this.stopResize();
      window.addEventListener('pointermove', this.onResizeMove, {
        passive: false,
      });
      window.addEventListener('pointerup', this.onResizeEnd);
      window.addEventListener('pointercancel', this.onResizeEnd);
    },
    handleResizeMove(event) {
      const state = this.resizing;
      if (!state || !this.image) return;
      event.preventDefault();
      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;
      let width = state.width;
      if (state.dir === 'e') width += dx;
      else if (state.dir === 'w') width -= dx;
      else if (state.dir === 's') width += dy * state.ratio;
      else if (state.dir === 'n') width -= dy * state.ratio;
      width = Math.round(Math.max(48, Math.min(state.maxWidth, width)));
      this.image.setAttribute('width', String(width));
      this.image.removeAttribute('height');
      this.sync();
      this.updateSizeLabel();
    },
    stopResize() {
      if (!this.resizing) return;
      this.resizing = null;
      window.removeEventListener('pointermove', this.onResizeMove, {
        passive: false,
      });
      window.removeEventListener('pointerup', this.onResizeEnd);
      window.removeEventListener('pointercancel', this.onResizeEnd);
      try {
        this.$ownerInstance.callMethod('onImageResized');
      } catch (error) {
        // 不支持 callMethod 时忽略，关闭页面仍会 flush
      }
    },
    updateSizeLabel() {
      const label = this.overlay && this.overlay.querySelector('.ql-image-size');
      if (!label || !this.image) return;
      const width = Math.round(this.image.getBoundingClientRect().width);
      const naturalWidth = this.image.naturalWidth || width;
      const naturalHeight =
        this.image.naturalHeight || this.image.height || width;
      const height = Math.round(
        (width / Math.max(1, naturalWidth)) * naturalHeight,
      );
      const next = width + ' × ' + height;
      // 必须判断内容是否变化：textContent 重复赋值也会触发 MutationObserver，
      // 和 sync() 形成死循环把 WebView 卡死。
      if (label.textContent !== next) label.textContent = next;
    },
    sync() {
      if (!this.image || !this.overlay || !this.container) return;
      if (!this.image.isConnected) {
        this.hideOverlay();
        return;
      }
      const containerRect = this.container.getBoundingClientRect();
      const imageRect = this.image.getBoundingClientRect();
      const editorRect = this.editor.getBoundingClientRect();
      if (
        imageRect.bottom < editorRect.top ||
        imageRect.top > editorRect.bottom
      ) {
        this.hideOverlay();
        return;
      }
      this.overlay.style.left =
        imageRect.left -
        containerRect.left +
        this.container.scrollLeft +
        'px';
      this.overlay.style.top =
        imageRect.top - containerRect.top + this.container.scrollTop + 'px';
      this.overlay.style.width = imageRect.width + 'px';
      this.overlay.style.height = imageRect.height + 'px';
      this.updateSizeLabel();
    },
    handleViewportChange() {
      if (this.viewportTimer) clearTimeout(this.viewportTimer);
      this.viewportTimer = setTimeout(() => {
        this.viewportTimer = 0;
        // 键盘收起/屏幕旋转后原生浮层不会自己收；直接收掉，再点图片会重新出现。
        this.hideOverlay();
      }, 180);
    },
    hideOverlay() {
      if (this.image) {
        try {
          document.dispatchEvent(
            new KeyboardEvent('keyup', { keyCode: 0, bubbles: true }),
          );
        } catch (error) {
          // 极老的 WebView 没有 KeyboardEvent 时只清理 JS 状态
        }
      }
      this.image = null;
      this.overlay = null;
    },
    removeOverlay() {
      if (this.overlay && this.overlay.parentNode) {
        this.overlay.parentNode.removeChild(this.overlay);
      }
      this.image = null;
      this.overlay = null;
    },
  },
};
</script>

<template>
  <view
    class="ld-page editor-page note-editor-page"
    :class="theme.themeClass"
    :style="{ backgroundColor: spec.bg, color: spec.ink }"
  >
    <view class="editor-head">
      <view class="back" @click="close">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ t('note.title') }}</text>
      </view>
      <view class="editor-head-actions">
        <view class="editor-icon-btn" @click="removeNote">
          <ThemeIcon name="trash" glyph="×" :size="16" tone="danger" />
        </view>
      </view>
    </view>

    <view
      class="editor-body"
      :overlay-sync="imageSync"
      :change:overlay-sync="noteImageEditor.refresh"
      :keyboard-open="keyboardOpen"
      :change:keyboard-open="noteImageEditor.onKeyboardChange"
    >
      <editor
        id="note-editor"
        class="note-editor"
        :placeholder="t('note.placeholder')"
        :show-img-size="true"
        :show-img-toolbar="true"
        :show-img-resize="true"
        @ready="onEditorReady"
        @focus="onEditorFocus"
        @blur="onEditorBlur"
        @input="onInput"
      />
    </view>

    <view
      v-if="paletteOpen && !drawOpen"
      class="editor-palette"
      @mousedown.prevent
    >
      <view
        v-for="color in NOTE_COLORS"
        :key="color.id"
        class="editor-swatch"
        :class="{ 'is-active': note?.color === color.id }"
        :style="{ backgroundColor: color.bg }"
        @click="applyColor(color.id)"
      />
    </view>

    <!-- mousedown.prevent：点工具栏时不要抢走 editor 的焦点，否则键盘会先收起再被 format 唤起。 -->
    <view v-if="!drawOpen" class="editor-toolbar" @mousedown.prevent>
      <view class="editor-tool-row editor-tool-icons">
        <view class="editor-tool-icon" @click="pickImage">
          <ThemeIcon name="image" glyph="▧" :size="22" tone="current" />
        </view>
        <view class="editor-tool-icon" @click="openDraw">
          <ThemeIcon name="edit" glyph="✎" :size="22" tone="current" />
        </view>
        <view class="editor-tool-icon" @click="insertCurrentTime">
          <ThemeIcon name="alarm" glyph="◷" :size="22" tone="current" />
        </view>
        <view class="editor-tool-icon" @click="paletteOpen = !paletteOpen">
          <view
            class="editor-color-dot"
            :style="{ backgroundColor: spec.bg }"
          />
        </view>
      </view>

      <view class="editor-tool-row editor-format-row">
        <view
          class="editor-format-btn is-strong"
          :class="{ 'is-active': activeFormats.bold }"
          @click="toggleFormat('bold')"
          >B</view
        >
        <view
          class="editor-format-btn is-italic"
          :class="{ 'is-active': activeFormats.italic }"
          @click="toggleFormat('italic')"
          >I</view
        >
        <view
          class="editor-format-btn is-underline"
          :class="{ 'is-active': activeFormats.underline }"
          @click="toggleFormat('underline')"
          >U</view
        >
        <view
          class="editor-format-btn is-strike"
          :class="{ 'is-active': activeFormats.strike }"
          @click="toggleFormat('strike')"
          >S</view
        >
      </view>

      <view class="editor-tool-row editor-size-row">
        <text class="editor-size-label">{{ t('note.fontSize') }}</text>
        <view class="editor-size-track">
          <view class="editor-size-fill" :style="{ width: sizeFill }" />
          <view
            v-for="(option, index) in sizeOptions"
            :key="option.key"
            class="editor-size-dot"
            :class="{ 'is-active': activeSize === option.key }"
            :style="{ left: `${index * 50}%` }"
            @click.stop="applySize(option)"
          />
        </view>
        <text class="editor-size-value">{{ activeSizeLabel }}</text>
      </view>
    </view>

    <NoteDrawPad
      :visible="drawOpen"
      @close="drawOpen = false"
      @insert="insertDrawing"
    />
  </view>
</template>

<style scoped>
.editor-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  /* 与其他页面一致：给状态栏留出 52px，避免返回按钮压到状态栏。 */
  padding: 52px 14px 0;
  overflow: hidden;
  /* App 端父级带动画时 <editor> 容易渲染异常（内容写不进去），编辑页不要入场动画。 */
  animation: none !important;
}

.editor-head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  min-height: 38px;
}

.editor-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.editor-icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
}

.editor-body {
  display: flex;
  flex: 1;
  min-height: 0;
  margin: 6px 0 8px;
}

.note-editor {
  flex: 1;
  width: 100%;
  height: 100%;
  font-size: var(--ld-fs-body);
  line-height: 1.6;
  /* 颜色从页面根节点继承，避免改便签颜色时直接给 editor 组件打 style 触发重渲染。 */
  color: inherit;
}

/* 羊皮卷的像素字体只有 400 字重、没有斜体，页面又全局关闭了字体合成；
   富文本里的加粗/斜体要在这里单独允许合成，否则工具栏点了也看不出变化。 */
.editor-body :deep(.ql-editor) {
  font-synthesis: weight style;
}

/* 图片选中框由编辑器内置的 Quill 模块生成，DOM 在 editor 内部，用 :deep 覆盖默认灰白样式。 */
.editor-body :deep(.ql-image-overlay) {
  border: 1px dashed currentColor;
  border-radius: 2px;
}

.editor-body :deep(.ql-image-overlay .ql-image-handle) {
  width: 12px;
  height: 12px;
  background-color: #fff;
  border: 2px solid currentColor;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
}

.editor-body :deep(.ql-image-overlay .ql-image-size) {
  padding: 2px 6px;
  font-size: var(--ld-fs-note);
  line-height: 1.4;
  color: currentColor;
  background-color: rgba(255, 253, 247, 0.9);
  border: 1px solid rgba(59, 58, 54, 0.22);
  border-radius: 2px;
  opacity: 1;
}

.editor-body :deep(.ql-image-overlay .ql-image-toolbar) {
  position: absolute;
  top: 6px;
  left: 6px;
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 8px;
  color: #fff;
  background-color: rgba(32, 31, 28, 0.82);
  border-radius: 999px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  z-index: 101;
}

.editor-body :deep(.ql-image-overlay .ql-image-toolbar span) {
  padding: 0;
  font-size: var(--ld-fs-caption);
  line-height: 24px;
  border-right: 0;
}

/* 删除按钮固定在左上角后不需要指向图片的小三角。 */
.editor-body :deep(.ql-image-overlay .ql-image-toolbar .triangle-up) {
  display: none;
}

.editor-toolbar {
  flex: none;
  padding: 8px 0 calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid rgba(59, 58, 54, 0.12);
}

.theme-adaptly .editor-toolbar {
  border-top-color: rgba(16, 18, 43, 0.08);
}

.editor-tool-row {
  display: flex;
  align-items: center;
}

.editor-tool-icons {
  justify-content: center;
  gap: 14px;
}

.editor-tool-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  color: inherit;
  background-color: rgba(255, 253, 247, 0.52);
  border: 2px solid rgba(59, 58, 54, 0.18);
  border-radius: 2px;
  transition:
    transform var(--ld-dur-tap) var(--ld-ease-feedback),
    background-color var(--ld-dur-feedback) var(--ld-ease-feedback),
    box-shadow var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.editor-tool-icon:active {
  transform: scale(0.95);
}

/* 羊皮卷：像素方块按钮，保留硬边和右下投影 */
.theme-paper .editor-tool-icon {
  border-color: var(--ld-ink);
  border-radius: 0;
  box-shadow: 2px 2px 0 rgba(59, 58, 54, 0.16);
}

.theme-paper .editor-tool-icon:active {
  transform: translate(1px, 1px);
  box-shadow: none;
}

.theme-paper .editor-color-dot {
  border: 2px solid var(--ld-ink);
  border-radius: 0;
}

/* 晴空：和卡片一致的圆角白色浮块 */
.theme-adaptly .editor-tool-icon {
  background-color: rgba(255, 255, 255, 0.78);
  border: 1px solid rgba(16, 18, 43, 0.06);
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(16, 18, 43, 0.08);
}

.theme-adaptly .editor-tool-icon:active {
  transform: scale(0.94);
  box-shadow: 0 1px 2px rgba(16, 18, 43, 0.08);
}

.theme-adaptly .editor-color-dot {
  border: 1px solid rgba(16, 18, 43, 0.12);
  border-radius: 50%;
}

.editor-format-row {
  gap: 10px;
  margin-top: 8px;
}

.editor-format-btn {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: 52px;
  font-size: var(--ld-fs-number);
  color: inherit;
  background-color: rgba(255, 253, 247, 0.52);
  border: 2px solid rgba(59, 58, 54, 0.2);
  border-radius: 2px;
  transition:
    background-color var(--ld-dur-feedback) var(--ld-ease-feedback),
    color var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.editor-format-btn.is-strong {
  font-weight: 700;
}

.editor-format-btn.is-italic {
  font-style: italic;
}

.editor-format-btn.is-underline {
  text-decoration: underline;
}

.editor-format-btn.is-strike {
  text-decoration: line-through;
}

.editor-format-btn.is-active {
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-color: var(--ld-accent-dark);
}

/* 晴空：格式按钮改成和图标按钮一致的圆角白块 */
.theme-adaptly .editor-format-btn {
  height: 46px;
  color: var(--ld-ink);
  background-color: rgba(255, 255, 255, 0.78);
  border: 1px solid rgba(16, 18, 43, 0.06);
  border-radius: 14px;
  box-shadow: 0 2px 6px rgba(16, 18, 43, 0.06);
}

.theme-adaptly .editor-format-btn.is-active {
  color: #fff;
  background-color: var(--ld-accent);
  border-color: transparent;
  box-shadow: 0 2px 8px rgba(67, 87, 248, 0.28);
}

.editor-size-row {
  gap: 10px;
  margin-top: 16px;
}

.editor-size-label {
  flex: none;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-ink);
}

.editor-size-track {
  position: relative;
  flex: 1;
  height: 24px;
  margin: 0 9px;
}

.editor-size-track::before {
  position: absolute;
  top: 10px;
  right: 0;
  left: 0;
  height: 4px;
  content: '';
  background-color: rgba(59, 58, 54, 0.16);
  border-radius: 2px;
}

.editor-size-fill {
  position: absolute;
  top: 10px;
  left: 0;
  height: 4px;
  background-color: var(--ld-accent);
  border-radius: 2px;
  transition: width var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.editor-size-dot {
  position: absolute;
  top: 50%;
  width: 18px;
  height: 18px;
  background-color: var(--ld-panel);
  border: 2px solid var(--ld-text-soft);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.editor-size-dot.is-active {
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.editor-size-value {
  flex: none;
  min-width: 32px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
  text-align: right;
}

.editor-color-dot {
  width: 22px;
  height: 22px;
  border: 2px solid rgba(59, 58, 54, 0.4);
  border-radius: 2px;
}

.editor-palette {
  display: flex;
  flex: none;
  gap: 8px;
  padding: 8px 0;
}

.editor-swatch {
  width: 34px;
  height: 34px;
  border: 2px solid rgba(59, 58, 54, 0.18);
  border-radius: 2px;
}

.editor-swatch.is-active {
  border-color: var(--ld-ink);
  box-shadow: 0 0 0 2px var(--ld-accent-soft);
}
</style>
