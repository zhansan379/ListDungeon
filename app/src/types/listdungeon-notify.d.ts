declare module '@/uni_modules/listdungeon-notify' {
  export interface NativeScheduleOptions {
    id: string;
    title: string;
    body: string;
    timestamp: number;
    taskId: string;
    success?: () => void;
    fail?: (message: string) => void;
  }

  export interface NativeCancelOptions {
    id: string;
    success?: () => void;
    fail?: (message: string) => void;
  }

  export interface NativeTimerOptions {
    id: string;
    title: string;
    body: string;
    /** countdown / stopwatch / paused */
    mode: string;
    timestamp: number;
    taskId: string;
    success?: () => void;
    fail?: (message: string) => void;
  }

  export function schedule(options: NativeScheduleOptions): void;
  export function cancel(options: NativeCancelOptions): void;
  export function cancelAll(): void;
  export function requestPermission(): void;
  export function showTimer(options: NativeTimerOptions): void;
}
