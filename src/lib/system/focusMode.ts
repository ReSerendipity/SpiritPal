import { getSilentModeManager } from '@/lib/system/silentModeManager'

export async function enableFocusMode(): Promise<void> {
  await getSilentModeManager().enableSilentMode('focus')
}

export async function disableFocusMode(): Promise<void> {
  const state = getSilentModeManager().getState()
  if (state.isActive && state.reason === 'focus') {
    await getSilentModeManager().disableSilentMode('focus-finished')
  }
}

export function isFocusModeActive(): boolean {
  const state = getSilentModeManager().getState()
  return state.isActive && state.reason === 'focus'
}
