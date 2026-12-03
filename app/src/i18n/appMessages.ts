import type { MessageFunction } from 'vue-i18n';

type MessageContextLike = {
  named(key: string): unknown;
  interpolate(value: unknown): string;
};

/** 本项目文案只使用 `{name}` 形式的命名插值。 */
const INTERPOLATION = /\{(\w+)\}/g;

/**
 * 把一条文案编译成 vue-i18n 的消息函数。
 *
 * App（app-vue）构建里 `@dcloudio/uni-app-vite` 会把 `vue-i18n` 别名到内置的
 * 运行时构建，该构建不编译消息模板（只是把原文透传），`{count}` 这类占位符
 * 会原样显示在页面上。提前把文案转成消息函数后，运行时不会再走模板编译。
 */
export function compileMessage(source: string): MessageFunction {
  const parts: Array<string | { key: string }> = [];
  let lastIndex = 0;
  for (const match of source.matchAll(INTERPOLATION)) {
    const index = match.index ?? 0;
    parts.push(source.slice(lastIndex, index), { key: match[1]! });
    lastIndex = index + match[0].length;
  }
  if (!parts.length) {
    return () => source;
  }
  parts.push(source.slice(lastIndex));
  const format = (ctx: unknown) => {
    const { named, interpolate } = ctx as MessageContextLike;
    return parts
      .map((part) =>
        typeof part === 'string' ? part : interpolate(named(part.key)),
      )
      .join('');
  };
  return format as unknown as MessageFunction;
}

/** 深度遍历文案树，把所有字符串文案替换成消息函数。 */
export function compileMessages<T>(messages: T): T {
  if (typeof messages === 'string') {
    return compileMessage(messages) as unknown as T;
  }
  if (Array.isArray(messages)) {
    return messages.map((item) => compileMessages(item)) as unknown as T;
  }
  if (messages && typeof messages === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      messages as Record<string, unknown>,
    )) {
      result[key] = compileMessages(value);
    }
    return result as T;
  }
  return messages;
}
