import { createI18n, type I18n, type MessageCompiler } from 'vue-i18n';
import { describe, expect, it } from 'vitest';
import { compileMessages } from '../src/i18n/appMessages';
import enUS from '../src/i18n/messages/en-US';
import zhCN from '../src/i18n/messages/zh-CN';

const LOCALES = { 'zh-CN': zhCN, 'en-US': enUS } as const;

type Locale = keyof typeof LOCALES;

/** App 内置的 vue-i18n 运行时构建：不编译模板，原样返回文案。 */
const runtimeStub = ((source: string) => () =>
  source) as unknown as MessageCompiler;

const PARAMS: Record<string, string | number> = {
  count: 3,
  xp: 42,
  level: 7,
  days: 5,
  minutes: 12,
  hours: 2,
  duration: '12:34',
  time: '3m',
  title: 'Focus',
  label: 'A',
  name: 'Copy',
  month: 3,
  year: 2026,
  kind: 'work',
  range: '09:00-10:00',
  flow: 'Flow',
  overtime: '',
  path: '/tmp/a.json',
  error: 'E',
  text: 'Hi',
  record: 'stats',
  cloze: '{{blank}}',
};

function paramsFor(source: string): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  for (const match of source.matchAll(/\{(\w+)\}/g)) {
    params[match[1]!] = PARAMS[match[1]!] ?? `v-${match[1]!}`;
  }
  return params;
}

function entries(
  value: unknown,
  prefix = '',
): Array<{ key: string; source: string }> {
  if (typeof value === 'string') {
    return prefix ? [{ key: prefix, source: value }] : [];
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(
      ([key, child]) => entries(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [];
}

function createInstance(
  messages: Record<string, unknown>,
  messageCompiler?: MessageCompiler,
): I18n {
  return createI18n({
    legacy: false,
    locale: 'zh-CN',
    fallbackLocale: 'zh-CN',
    messages: messages as never,
    missingWarn: false,
    fallbackWarn: false,
    ...(messageCompiler ? { messageCompiler } : {}),
  });
}

function translate(
  instance: I18n,
  key: string,
  params?: Record<string, string | number>,
): string {
  const t = instance.global.t as unknown as (
    k: string,
    p?: Record<string, unknown>,
  ) => string;
  return params ? t(key, params) : t(key);
}

describe('App 端文案预编译', () => {
  it('复现内置运行时的行为：字符串文案不插值', () => {
    const i18n = createInstance({ 'zh-CN': zhCN }, runtimeStub);
    expect(translate(i18n, 'quest.index.statusPending', { count: 2 })).toBe(
      '待完成 {count}',
    );
  });

  it('编译成消息函数后与完整构建的输出一致', () => {
    for (const locale of Object.keys(LOCALES) as Locale[]) {
      const messages = { [locale]: LOCALES[locale] };
      const reference = createInstance(messages);
      const compiled = createInstance(
        compileMessages(messages) as Record<string, unknown>,
        runtimeStub,
      );
      for (const { key, source } of entries(LOCALES[locale])) {
        const params = paramsFor(source);
        expect(translate(compiled, key, params), `${locale} ${key}`).toBe(
          translate(reference, key, params),
        );
      }
    }
  });

  it('文案只使用简单的 {name} 插值（否则 App 端需要补编译规则）', () => {
    for (const locale of Object.keys(LOCALES) as Locale[]) {
      for (const { key, source } of entries(LOCALES[locale])) {
        expect(source, `${locale} ${key}`).not.toMatch(/[|@]/);
        for (const match of source.matchAll(/\{([^{}]*)\}/g)) {
          expect(match[1], `${locale} ${key}`).toMatch(/^\w+$/);
        }
      }
    }
  });
});
