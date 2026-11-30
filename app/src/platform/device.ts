import { ulid } from '../domain/ids';
import { getDeviceTimeZone } from '../domain/time';

const DEVICE_ID_KEY = 'listdungeon.device_id';

function storageGet(key: string): string {
  const uniApi = (globalThis as { uni?: any }).uni;
  try {
    const value = uniApi?.getStorageSync(key);
    if (typeof value === 'string' && value) return value;
  } catch {
    // 继续尝试 localStorage
  }
  try {
    const value = (
      globalThis as { localStorage?: Storage }
    ).localStorage?.getItem(key);
    if (value) return value;
  } catch {
    // 忽略
  }
  return '';
}

function storageSet(key: string, value: string): void {
  const uniApi = (globalThis as { uni?: any }).uni;
  try {
    uniApi?.setStorageSync(key, value);
  } catch {
    // 忽略
  }
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(
      key,
      value,
    );
  } catch {
    // 忽略
  }
}

export function getDeviceId(): string {
  let id = storageGet(DEVICE_ID_KEY);
  if (!id) {
    id = ulid(Date.now());
    storageSet(DEVICE_ID_KEY, id);
  }
  return id;
}

export function getTimeZone(): string {
  return getDeviceTimeZone();
}
