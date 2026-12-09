// Update announcements are available on mobile only.
export async function checkForUpdateNow(): Promise<void> {}
export function listenUpdateChecks(): () => void {
  return () => {}
}
export async function syncUpdateCheckTask(): Promise<void> {}
