import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOCUS_REMINDER_INTERVALS, getDueFocusReminderIndex, sendFocusReminder } from '@/lib/nurture/focusReminders'
import { useSettingsStore } from '@/stores/settingsStore'

describe('focusReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useSettingsStore.setState({ notifications: true })
    vi.mocked(isPermissionGranted).mockResolvedValue(true)
    vi.mocked(requestPermission).mockResolvedValue('granted')
    vi.mocked(sendNotification).mockResolvedValue(undefined)
  })

  afterEach(() => {
    useSettingsStore.setState({ notifications: true, focusReminderIntervalMinutes: 10 })
  })

  it('提供关闭、5、10、15 分钟四档节奏', () => {
    expect(FOCUS_REMINDER_INTERVALS).toEqual([0, 5, 10, 15])
  })

  it('关闭或非法间隔不产生提醒', () => {
    expect(getDueFocusReminderIndex(600, 3600, 0, 0)).toBeNull()
    expect(getDueFocusReminderIndex(600, 3600, 7, 0)).toBeNull()
    expect(getDueFocusReminderIndex(Number.NaN, 3600, 10, 0)).toBeNull()
  })

  it('到达间隔节点只提醒一次，后台跳过多个节点时只补最新一条', () => {
    expect(getDueFocusReminderIndex(599, 3600, 10, 0)).toBeNull()
    expect(getDueFocusReminderIndex(600, 3600, 10, 0)).toBe(1)
    expect(getDueFocusReminderIndex(600, 3600, 10, 1)).toBeNull()
    expect(getDueFocusReminderIndex(1800, 3600, 10, 1)).toBe(3)
  })

  it('完成时刻不额外发送节奏提醒', () => {
    expect(getDueFocusReminderIndex(3600, 3600, 10, 2)).toBeNull()
  })

  it('尊重通知开关，授权后发送系统通知', async () => {
    await sendFocusReminder('番茄钟', '已专注 10 分钟')
    expect(sendNotification).toHaveBeenCalledWith({ title: '番茄钟', body: '已专注 10 分钟' })

    vi.clearAllMocks()
    useSettingsStore.setState({ notifications: false })
    await sendFocusReminder('番茄钟', '已专注 20 分钟')
    expect(isPermissionGranted).not.toHaveBeenCalled()
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('未授权时先请求权限，拒绝后不发送', async () => {
    vi.mocked(isPermissionGranted).mockResolvedValue(false)
    vi.mocked(requestPermission).mockResolvedValue('denied')
    await sendFocusReminder('番茄钟', '已专注 10 分钟')
    expect(requestPermission).toHaveBeenCalledOnce()
    expect(sendNotification).not.toHaveBeenCalled()
  })
})
