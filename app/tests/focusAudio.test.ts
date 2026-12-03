import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 模拟 App 端 InnerAudioContext：play/pause 是异步下发给原生播放器的，
 * 可以被「吞掉」或迟到，这里用 swallowPlays / emitPause 复现这两种竞态。
 */
interface FakeAudioContext {
  src: string;
  loop: boolean;
  volume: number;
  playing: boolean;
  plays: number;
  pauses: number;
  stops: number;
  seeks: number;
  swallowPlays: number;
  play(): void;
  pause(): void;
  stop(): void;
  seek(position: number): void;
  onPlay(cb: () => void): void;
  onPause(cb: () => void): void;
  onStop(cb: () => void): void;
  onEnded(cb: () => void): void;
  onError(cb: (error: unknown) => void): void;
  emitPause(): void;
}

function createFakeAudio(src = ''): FakeAudioContext {
  const playHandlers: Array<() => void> = [];
  const pauseHandlers: Array<() => void> = [];
  const stopHandlers: Array<() => void> = [];
  const audio: FakeAudioContext = {
    src,
    loop: false,
    volume: 1,
    playing: false,
    plays: 0,
    pauses: 0,
    stops: 0,
    seeks: 0,
    swallowPlays: 0,
    play() {
      audio.plays += 1;
      if (audio.swallowPlays > 0) {
        audio.swallowPlays -= 1;
        return;
      }
      audio.playing = true;
      playHandlers.forEach((cb) => cb());
    },
    pause() {
      audio.pauses += 1;
      audio.playing = false;
      pauseHandlers.forEach((cb) => cb());
    },
    stop() {
      audio.stops += 1;
      audio.playing = false;
      stopHandlers.forEach((cb) => cb());
    },
    seek() {
      audio.seeks += 1;
    },
    onPlay(cb) {
      playHandlers.push(cb);
    },
    onPause(cb) {
      pauseHandlers.push(cb);
    },
    onStop(cb) {
      stopHandlers.push(cb);
    },
    onEnded() {
      // 测试不覆盖自然结束
    },
    onError() {
      // 忽略
    },
    emitPause() {
      audio.playing = false;
      pauseHandlers.forEach((cb) => cb());
    },
  };
  return audio;
}

function installUni(options: { swallowPlays?: number } = {}): {
  contexts: FakeAudioContext[];
} {
  const contexts: FakeAudioContext[] = [];
  vi.stubGlobal('uni', {
    setInnerAudioOption: () => undefined,
    createInnerAudioContext: () => {
      const audio = createFakeAudio();
      audio.swallowPlays = options.swallowPlays ?? 0;
      contexts.push(audio);
      return audio;
    },
  });
  return { contexts };
}

function findBySrc(
  contexts: FakeAudioContext[],
  part: string,
): FakeAudioContext {
  const found = contexts.find((audio) => audio.src.includes(part));
  if (!found) throw new Error(`未创建音频：${part}`);
  return found;
}

async function loadAudio(): Promise<
  typeof import('../src/platform/focusAudio')
> {
  vi.resetModules();
  return await import('../src/platform/focusAudio');
}

describe('focus audio', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('合并快速开关，最终只按最后一次状态播放', async () => {
    const { contexts } = installUni();
    const audio = await loadAudio();

    audio.setSoundEnabled(true);
    audio.playMusic('work');
    vi.advanceTimersByTime(20);
    audio.setSoundEnabled(false);
    vi.advanceTimersByTime(20);
    audio.setSoundEnabled(true);
    audio.playChime('break');
    audio.playMusic('work');
    vi.advanceTimersByTime(300);

    const work = findBySrc(contexts, 'focus-work');
    const chime = findBySrc(contexts, 'chime-break');
    expect(work.plays).toBe(1);
    expect(chime.plays).toBe(1);
  });

  it('开启后立即按目标音量播放，不做淡入', async () => {
    const { contexts } = installUni();
    const audio = await loadAudio();

    audio.playMusic('work');
    vi.advanceTimersByTime(80);
    const work = findBySrc(contexts, 'focus-work');
    expect(work.playing).toBe(true);
    expect(work.volume).toBe(0.8);
  });

  it('关闭时只静音不暂停，再次开启立即出声且不重新 play', async () => {
    const { contexts } = installUni();
    const audio = await loadAudio();

    audio.playMusic('work');
    vi.advanceTimersByTime(200);
    const work = findBySrc(contexts, 'focus-work');
    expect(work.playing).toBe(true);
    expect(work.volume).toBe(0.8);

    audio.setSoundEnabled(false);
    vi.advanceTimersByTime(20);
    expect(work.pauses).toBe(0);
    expect(work.playing).toBe(true);
    expect(work.volume).toBe(0);

    audio.setSoundEnabled(true);
    vi.advanceTimersByTime(20);
    expect(work.plays).toBe(1);
    expect(work.volume).toBe(0.8);
    expect(work.playing).toBe(true);
  });

  it('play 被原生吞掉后会重试', async () => {
    const { contexts } = installUni({ swallowPlays: 1 });
    const audio = await loadAudio();

    audio.playMusic('work');
    vi.advanceTimersByTime(200);
    const work = findBySrc(contexts, 'focus-work');
    expect(work.plays).toBe(1);
    expect(work.playing).toBe(false);

    vi.advanceTimersByTime(1200);
    expect(work.plays).toBe(2);
    expect(work.playing).toBe(true);
  });

  it('目标仍是播放时，迟到的暂停会自动补播', async () => {
    const { contexts } = installUni();
    const audio = await loadAudio();

    audio.playMusic('work');
    vi.advanceTimersByTime(200);
    const work = findBySrc(contexts, 'focus-work');
    expect(work.playing).toBe(true);

    // 模拟原生把后到的 pause 生效，覆盖了刚才的 play
    work.emitPause();
    vi.advanceTimersByTime(400);
    expect(work.plays).toBeGreaterThanOrEqual(2);
    expect(work.playing).toBe(true);
  });

  it('提示音用 seek 重播，不调用 stop+play', async () => {
    const { contexts } = installUni();
    const audio = await loadAudio();

    audio.playChime('flow');
    vi.advanceTimersByTime(100);
    audio.playChime('flow');
    vi.advanceTimersByTime(100);

    const chime = findBySrc(contexts, 'chime-flow');
    expect(chime.stops).toBe(0);
    expect(chime.seeks).toBeGreaterThanOrEqual(2);
    expect(chime.plays).toBeGreaterThanOrEqual(1);
  });
});
