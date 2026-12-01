import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import '@/lib/system/i18n'
import { PetActionList, type PetActionListProps } from '@/components/pet/PetActionList'

describe('PetActionList 专注提醒配置', () => {
  it('在番茄钟子菜单中切换提醒节奏', () => {
    const onSetFocusReminderInterval = vi.fn()
    const props: PetActionListProps = {
      actionsListRef: createRef<HTMLDivElement>(),
      statusCardMode: 'off',
      statusHMeasured: 0,
      dialogueZoneH: 0,
      actionSub: 'pomodoro',
      currentCharacterId: 'doro',
      silentActive: false,
      isMini: false,
      showWindowBorder: false,
      edgeSnapEnabled: true,
      isRoam: false,
      focusReminderIntervalMinutes: 10,
      onSetFocusReminderInterval,
      onToggleSub: vi.fn(),
      onTriggerPet: vi.fn(),
      onFeed: vi.fn(),
      onPlay: vi.fn(),
      onBathe: vi.fn(),
      onDialogue: vi.fn(),
      onStartPomodoro: vi.fn(),
      onScreenshot: vi.fn(),
      onLook: vi.fn(),
      onSilence: vi.fn(),
      onSilenceFive: vi.fn(),
      onToggleMini: vi.fn(),
      onCollapsePanel: vi.fn(),
      onToggleWindowBorder: vi.fn(),
      onToggleEdgeSnap: vi.fn(),
      onToggleRoam: vi.fn(),
      onToggleStatusCard: vi.fn(),
      onSwitchCharacter: vi.fn(),
      onExit: vi.fn(),
      onOpenSettings: vi.fn(),
      onOpenAppearanceSettings: vi.fn(),
      onOpenChat: vi.fn(),
    }

    render(<PetActionList {...props} />)
    expect(screen.getByText('提醒节奏')).toBeInTheDocument()
    fireEvent.click(screen.getByText('每 5 分钟'))
    expect(onSetFocusReminderInterval).toHaveBeenCalledWith(5)
  })
})
