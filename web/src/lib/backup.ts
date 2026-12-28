import type { Copy } from "./db"

const TWO_DAYS = 2 * 24 * 60 * 60 * 1000

// Both times come from the server, so being offline for days isn't a failure.
export function backupIsLate({ backup, readAt }: Pick<Copy, "backup" | "readAt">): boolean {
  if (!backup) return false
  if (!backup.read_at) return backup.failing
  return readAt !== null && Date.parse(readAt) - Date.parse(backup.read_at) > TWO_DAYS
}
