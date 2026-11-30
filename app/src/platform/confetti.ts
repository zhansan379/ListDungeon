import confetti from 'canvas-confetti';

type ConfettiTheme = 'paper' | 'adaptly' | 'neon';

interface Palette {
  colors: string[];
  shapes: Array<'square' | 'circle'>;
}

const PALETTES: Record<ConfettiTheme, Palette> = {
  paper: {
    colors: ['#6b7f63', '#c98f4e', '#b96a5b', '#d8cfc0'],
    shapes: ['square'],
  },
  adaptly: {
    colors: ['#4357f8', '#ddff49', '#8b7cff', '#ffffff'],
    shapes: ['circle', 'square'],
  },
  neon: {
    colors: ['#ddff49', '#6c7bff', '#efff8d', '#ffffff'],
    shapes: ['square', 'circle'],
  },
};

/**
 * 升级彩带：canvas-confetti，纯 canvas 绘制，H5 与 App 的 webview 都能用。
 * 颜色跟随当前主题；开启系统「减少动态效果」时自动不播放。
 */
export function fireLevelUpConfetti(theme: string): void {
  if (typeof document === 'undefined') return;

  const palette = PALETTES[theme as ConfettiTheme] ?? PALETTES.adaptly;
  const common = {
    colors: palette.colors,
    shapes: palette.shapes,
    zIndex: 300,
    disableForReducedMotion: true,
    scalar: 0.9,
    ticks: 180,
  };

  try {
    confetti({
      ...common,
      particleCount: 70,
      spread: 68,
      startVelocity: 42,
      origin: { x: 0.5, y: 0.36 },
    });

    setTimeout(() => {
      confetti({
        ...common,
        particleCount: 45,
        angle: 60,
        spread: 55,
        origin: { x: 0, y: 0.55 },
      });
    }, 120);

    setTimeout(() => {
      confetti({
        ...common,
        particleCount: 45,
        angle: 120,
        spread: 55,
        origin: { x: 1, y: 0.55 },
      });
    }, 200);
  } catch (error) {
    console.warn('[ListDungeon] 彩带播放失败', error);
  }
}
