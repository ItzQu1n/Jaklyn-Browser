/** Minimum number of open tabs before closing the window asks first. */
export const QUIT_GUARD_MIN_TABS = 5;

/**
 * Whether closing a window with `tabCount` tabs should ask for confirmation.
 * Pure so the boundary can be unit-tested without a window.
 */
export function shouldConfirmClose(tabCount: number, enabled: boolean): boolean {
  return enabled && tabCount >= QUIT_GUARD_MIN_TABS;
}
