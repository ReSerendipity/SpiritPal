import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { useSettingsStore } from '@/stores/settingsStore'

export const FOCUS_REMINDER_INTERVALS = [0, 5, 10, 15] as const

export function getDueFocusReminderIndex(
  elapsedSec: number,
  durationSec: number,
  intervalMinutes: number,
  lastReminderIndex: number,
): number | null {
  if (!Number.isFinite(elapsedSec) || !Number.isFinite(durationSec)) return null
  if (!FOCUS_REMINDER_INTERVALS.includes(intervalMinutes as (typeof FOCUS_REMINDER_INTERVALS)[number])) return null
  if (intervalMinutes === 0 || elapsedSec <= 0 || durationSec <= 0) return null

  const intervalSec = intervalMinutes * 60
  const dueIndex = Math.floor(elapsedSec / intervalSec)
  if (dueIndex <= lastReminderIndex || dueIndex * intervalSec >= durationSec) return null
  return dueIndex
}

export async function sendFocusReminder(title: string, body: string): Promise<void> {
  if (!useSettingsStore.getState().notifications) return
  try {
    let granted = await isPermissionGranted()
    if (!granted) granted = (await requestPermission()) === 'granted'
    if (granted) await sendNotification({ title, body })
  } catch {
    // 非 Tauri 环境或权限被拒时保留桌面气泡，不阻断专注计时。
  }
}
