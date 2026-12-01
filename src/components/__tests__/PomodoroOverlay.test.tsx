import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PomodoroOverlay } from '@/components/PomodoroOverlay'

describe('PomodoroOverlay 提醒节奏', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T10:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('按配置间隔提醒且同一节点不重复', () => {
    const onReminder = vi.fn()
    const startedAt = Date.now()
    const { unmount } = render(
      <PomodoroOverlay
        duration={1800}
        startedAt={startedAt}
        reminderIntervalMinutes={5}
        onReminder={onReminder}
        onStop={vi.fn()}
        onComplete={vi.fn()}
      />,
    )

    act(() => vi.advanceTimersByTime(5 * 60_000))
    expect(onReminder).toHaveBeenCalledTimes(1)
    expect(onReminder).toHaveBeenLastCalledWith(5)

    act(() => vi.advanceTimersByTime(1000))
    expect(onReminder).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('关闭提醒后不触发回调', () => {
    const onReminder = vi.fn()
    const { unmount } = render(
      <PomodoroOverlay
        duration={1800}
        startedAt={Date.now()}
        reminderIntervalMinutes={0}
        onReminder={onReminder}
        onStop={vi.fn()}
        onComplete={vi.fn()}
      />,
    )

    act(() => vi.advanceTimersByTime(10 * 60_000))
    expect(onReminder).not.toHaveBeenCalled()
    unmount()
  })
})
