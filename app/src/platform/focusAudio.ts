/**
 * 专注页内置环境音：全部为本地合成音频，避免版权与网络依赖。
 *
 * App 端的 InnerAudioContext 和 H5 的 <audio> 不一样：play/pause 是异步下发给原生播放器的，
 * 快速连点时先后顺序会错乱（play 还在准备时又来了 pause，或反过来），表现为「音乐/提示音
 * 偶尔没声音」。这里不直接翻译开关动作，而是维护每个播放器的目标状态（wantPlay），
 * 用事件回调 + 重试把实际状态往目标状态收敛，并把连点合并成一次操作。
 */
export type FocusChime = 'flow' | 'break' | 'return';

type TrackKind = 'work' | 'break';

const WORK_SRC = '/static/audio/focus-work.mp3';
const BREAK_SRC = '/static/audio/focus-break.mp3';
const CHIME_SRC: Record<FocusChime, string> = {
  flow: '/static/audio/chime-flow.mp3',
  break: '/static/audio/chime-break.mp3',
  return: '/static/audio/chime-return.mp3',
};

const MUSIC_VOLUME = 0.8;
const CHIME_VOLUME = 0.62;
const FADE_STEP_MS = 60;
const PLAY_RETRY_MS = 500;
const PLAY_MAX_RETRY = 3;
/** 连点合并窗口：窗口内只应用最后一次目标状态 */
const MUSIC_DEBOUNCE_MS = 80;
const CHIME_DEBOUNCE_MS = 60;

interface AudioHandle {
  ctx: UniApp.InnerAudioContext;
  name: string;
  loop: boolean;
  volume: number;
  /** 期望状态：true 表示这个播放器应该出声 */
  wantPlay: boolean;
  /** 原生回调确认正在播放 */
  playing: boolean;
  retries: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  fadeTimer: ReturnType<typeof setInterval> | null;
}

let enabled = true;
let desiredKind: TrackKind | null = null;
let musicPaused = false;
let musicTimer: ReturnType<typeof setTimeout> | null = null;
let chimeTimer: ReturnType<typeof setTimeout> | null = null;
let pendingChime: FocusChime | null = null;

const tracks = new Map<TrackKind, AudioHandle>();
const chimes = new Map<FocusChime, AudioHandle>();
let audioOptionReady = false;

function ensureAudioOption(): void {
  if (audioOptionReady) return;
  audioOptionReady = true;
  try {
    uni.setInnerAudioOption({
      mixWithOther: true,
      fail: () => undefined,
    });
  } catch {
    // 旧基座不支持时忽略
  }
}

function clearRetry(handle: AudioHandle): void {
  if (handle.retryTimer === null) return;
  clearTimeout(handle.retryTimer);
  handle.retryTimer = null;
}

function clearFade(handle: AudioHandle): void {
  if (handle.fadeTimer === null) return;
  clearInterval(handle.fadeTimer);
  handle.fadeTimer = null;
}

function setVolume(handle: AudioHandle, value: number): void {
  const next = Math.max(0, Math.min(1, value));
  handle.volume = next;
  try {
    handle.ctx.volume = next;
  } catch {
    // 个别机型在切源瞬间设置音量会抛错，不影响播放
  }
}

function callPlay(handle: AudioHandle): void {
  try {
    handle.ctx.play();
  } catch (error) {
    console.warn('[ListDungeon] 音频播放失败', handle.name, error);
  }
}

/**
 * 播放没有按预期生效时补一次 play。App 端常见的是 play 被随后的 pause 覆盖，
 * 或者原生播放器还在准备阶段吞掉了这次调用。
 */
function scheduleRetry(handle: AudioHandle, delay: number): void {
  if (!handle.wantPlay || handle.playing) return;
  if (handle.retries >= PLAY_MAX_RETRY) return;
  if (handle.retryTimer !== null) {
    clearTimeout(handle.retryTimer);
    handle.retryTimer = null;
  }
  handle.retryTimer = setTimeout(() => {
    handle.retryTimer = null;
    if (!handle.wantPlay || handle.playing) return;
    handle.retries += 1;
    callPlay(handle);
    scheduleRetry(handle, PLAY_RETRY_MS);
  }, delay);
}

function setWantPlay(handle: AudioHandle, want: boolean): void {
  if (want) {
    if (!handle.wantPlay) handle.retries = 0;
    handle.wantPlay = true;
    if (!handle.playing) callPlay(handle);
    scheduleRetry(handle, PLAY_RETRY_MS * 2);
    return;
  }

  const wasActive = handle.wantPlay || handle.playing;
  handle.wantPlay = false;
  handle.retries = 0;
  clearRetry(handle);
  if (!wasActive) return;
  try {
    handle.ctx.pause();
  } catch {
    // 未开始播放时 pause 可能抛错，忽略
  }
}

function fadeTo(
  handle: AudioHandle,
  target: number,
  durationMs: number,
  done?: () => void,
): void {
  clearFade(handle);
  const from = handle.volume;
  if (Math.abs(target - from) < 0.02) {
    setVolume(handle, target);
    done?.();
    return;
  }
  const steps = Math.max(1, Math.round(durationMs / FADE_STEP_MS));
  let step = 0;
  handle.fadeTimer = setInterval(() => {
    step += 1;
    const progress = Math.min(1, step / steps);
    setVolume(handle, from + (target - from) * progress);
    if (progress >= 1) {
      clearFade(handle);
      done?.();
    }
  }, FADE_STEP_MS);
}

function createHandle(
  src: string,
  options: { name: string; loop: boolean; volume: number },
): AudioHandle {
  ensureAudioOption();
  const ctx = uni.createInnerAudioContext();
  const handle: AudioHandle = {
    ctx,
    name: options.name,
    loop: options.loop,
    volume: 0,
    wantPlay: false,
    playing: false,
    retries: 0,
    retryTimer: null,
    fadeTimer: null,
  };
  ctx.src = src;
  ctx.loop = options.loop;
  ctx.volume = 0;
  ctx.onPlay(() => {
    handle.playing = true;
    handle.retries = 0;
    clearRetry(handle);
    // 迟到的 play：目标已经是暂停，补一次 pause 让实际状态跟目标一致
    if (!handle.wantPlay) {
      try {
        ctx.pause();
      } catch {
        // 忽略
      }
    }
  });
  ctx.onPause(() => {
    handle.playing = false;
    // 目标仍是播放（比如播放途中被随后的 pause 覆盖）时补一次 play
    if (handle.wantPlay) scheduleRetry(handle, 80);
  });
  ctx.onStop(() => {
    handle.playing = false;
    if (handle.wantPlay) scheduleRetry(handle, 80);
  });
  ctx.onEnded(() => {
    handle.playing = false;
    if (handle.loop && handle.wantPlay) {
      // loop 音理论上不会 ended，兜底重播
      scheduleRetry(handle, 80);
      return;
    }
    handle.wantPlay = false;
    handle.retries = 0;
    clearRetry(handle);
  });
  ctx.onError((error) => {
    handle.playing = false;
    console.warn('[ListDungeon] 专注背景音播放失败', options.name, error);
  });
  setVolume(handle, options.volume);
  return handle;
}

function trackFor(kind: TrackKind): AudioHandle {
  let handle = tracks.get(kind);
  if (!handle) {
    handle = createHandle(kind === 'work' ? WORK_SRC : BREAK_SRC, {
      name: kind === 'work' ? '专注背景音' : '休息背景音',
      loop: true,
      volume: 0,
    });
    tracks.set(kind, handle);
  }
  return handle;
}

function chimeFor(kind: FocusChime): AudioHandle {
  let handle = chimes.get(kind);
  if (!handle) {
    handle = createHandle(CHIME_SRC[kind], {
      name: `提示音 ${kind}`,
      loop: false,
      volume: CHIME_VOLUME,
    });
    chimes.set(kind, handle);
  }
  return handle;
}

function silence(handle: AudioHandle): void {
  clearFade(handle);
  setVolume(handle, 0);
  setWantPlay(handle, false);
}

function applyMusic(): void {
  // 首次播放时按需创建播放器（懒加载，避免没开声音也建原生实例）
  if (enabled && !musicPaused && desiredKind) trackFor(desiredKind);
  for (const [kind, handle] of tracks) {
    const active = enabled && !musicPaused && desiredKind === kind;
    if (active) {
      setWantPlay(handle, true);
      fadeTo(handle, MUSIC_VOLUME, handle.playing ? 600 : 900);
    } else {
      fadeTo(handle, 0, 320, () => setWantPlay(handle, false));
    }
  }
}

function scheduleMusicApply(delay = MUSIC_DEBOUNCE_MS): void {
  if (musicTimer !== null) clearTimeout(musicTimer);
  musicTimer = setTimeout(() => {
    musicTimer = null;
    applyMusic();
  }, delay);
}

function triggerChime(kind: FocusChime): void {
  const handle = chimeFor(kind);
  clearRetry(handle);
  handle.retries = 0;
  // 不用 stop()+play()：App 端 stop 是异步的，紧接着的 play 会被原生播放器吞掉
  try {
    handle.ctx.seek(0);
  } catch {
    // 未播放时跳转可能失败，忽略
  }
  setWantPlay(handle, true);
}

export function setSoundEnabled(value: boolean): void {
  enabled = value;
  if (value) {
    scheduleMusicApply();
    return;
  }

  if (musicTimer !== null) {
    clearTimeout(musicTimer);
    musicTimer = null;
  }
  if (chimeTimer !== null) {
    clearTimeout(chimeTimer);
    chimeTimer = null;
  }
  pendingChime = null;

  for (const handle of tracks.values()) silence(handle);
  for (const handle of chimes.values()) setWantPlay(handle, false);
}

export function playMusic(kind: TrackKind): void {
  if (!enabled) return;
  desiredKind = kind;
  musicPaused = false;
  scheduleMusicApply();
}

export function pauseMusic(): void {
  if (musicPaused) return;
  musicPaused = true;
  scheduleMusicApply(0);
}

export function resumeMusic(): void {
  if (!enabled || !desiredKind || !musicPaused) return;
  musicPaused = false;
  scheduleMusicApply(0);
}

export function stopMusic(): void {
  desiredKind = null;
  musicPaused = false;
  if (musicTimer !== null) {
    clearTimeout(musicTimer);
    musicTimer = null;
  }
  for (const handle of tracks.values()) silence(handle);
}

export function playChime(kind: FocusChime): void {
  if (!enabled) return;
  pendingChime = kind;
  if (chimeTimer !== null) return;
  chimeTimer = setTimeout(() => {
    chimeTimer = null;
    const target = pendingChime;
    pendingChime = null;
    if (!target || !enabled) return;
    triggerChime(target);
  }, CHIME_DEBOUNCE_MS);
}
