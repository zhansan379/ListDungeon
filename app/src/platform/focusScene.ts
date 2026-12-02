/** 专注页背景：用户提供的西方玄幻插画，已裁掉手机截图黑边并压缩为 720×1240 */
export const FOCUS_SCENES = [
  '/static/focus/whale-castle.jpg',
  '/static/focus/sword-hill.jpg',
  '/static/focus/witch-tree.jpg',
  '/static/focus/cloud-wolf.jpg',
  '/static/focus/cliff-harbor.jpg',
  '/static/focus/church-hill.jpg',
  '/static/focus/eagle-castle.jpg',
] as const;

/** 同一个 timer id 始终对应同一张背景，切后台/重开 App 不会换图 */
export function focusSceneFor(seed: string): string {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const value = hash >>> 0;
  return FOCUS_SCENES[value % FOCUS_SCENES.length] ?? FOCUS_SCENES[0];
}
