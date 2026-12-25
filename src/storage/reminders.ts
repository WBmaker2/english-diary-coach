export const BACKUP_REMINDER_KEY = "english-diary-coach:v1:backupReminder";
export const BACKUP_REMINDER_STEP = 30;

export function readBackupReminderCount(): number | null {
  try {
    const raw = window.localStorage.getItem(BACKUP_REMINDER_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

/** 백업(내보내기)했거나 알림을 숨겼을 때 현재 일기 개수를 기준으로 기록 */
export function acknowledgeBackup(entriesCount: number): void {
  try {
    window.localStorage.setItem(BACKUP_REMINDER_KEY, String(Math.max(0, Math.floor(entriesCount))));
  } catch {
    // 저장소가 막혀 있으면 알림 기준을 저장하지 못해도 앱은 계속 동작한다.
  }
}

/**
 * 일기가 30개 이상이고, 마지막 백업/숨김 이후 30개 이상 더 쌓였으면 백업을 권한다.
 * 기준 개수보다 일기가 줄었다가 다시 30개 이상이 되어도 다시 알린다.
 */
export function shouldShowBackupReminder(
  entriesCount: number,
  lastAcknowledged: number | null = readBackupReminderCount(),
): boolean {
  if (entriesCount < BACKUP_REMINDER_STEP) return false;
  if (lastAcknowledged === null) return true;
  if (lastAcknowledged > entriesCount) return true;
  return entriesCount - lastAcknowledged >= BACKUP_REMINDER_STEP;
}
