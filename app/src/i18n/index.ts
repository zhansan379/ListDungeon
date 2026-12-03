import { createI18n } from 'vue-i18n';
import { compileMessages } from './appMessages';
import { detectLocale, writeLocale, type AppLocale } from './locale';
import enUS from './messages/en-US';
import zhCN from './messages/zh-CN';

export type { AppLocale } from './locale';
export { LOCALE_OPTIONS } from './locale';

/**
 * App（app-vue）构建内置的是 vue-i18n 运行时版本，消息模板不编译，
 * `{count}` 会原样输出；启动前先把文案转成消息函数。
 */
let messageFunctions = false;
// #ifdef APP-PLUS
messageFunctions = true;
// #endif

const localeMessages = {
  'zh-CN': zhCN,
  'en-US': enUS,
};

/**
 * 全局 i18n 实例。`legacy: false` 使用 Composition API，
 * 组件里 `const { t } = useI18n()`，非组件代码用下面的 `t()`。
 */
export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: detectLocale(),
  fallbackLocale: 'zh-CN',
  messages: messageFunctions ? compileMessages(localeMessages) : localeMessages,
  missingWarn: false,
  fallbackWarn: false,
});

/** 当前语言（响应式），切换后所有 t() 与 ui.labels 都会重新计算。 */
export const appLocale = i18n.global.locale as unknown as {
  value: AppLocale;
};

export function currentAppLocale(): AppLocale {
  return appLocale.value;
}

export function setAppLocale(locale: AppLocale): void {
  if (appLocale.value === locale) return;
  appLocale.value = locale;
  writeLocale(locale);
}

/** 给非组件代码（store / 通知 / 平台层）直接取当前语言的文案。 */
export function t(key: string, params?: Record<string, unknown>): string {
  return params
    ? (i18n.global.t as (k: string, p: Record<string, unknown>) => string)(
        key,
        params,
      )
    : (i18n.global.t as (k: string) => string)(key);
}
