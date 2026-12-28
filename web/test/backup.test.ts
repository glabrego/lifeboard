import { expect, test } from "vitest"
import { backupIsLate } from "../src/lib/backup"

const readAt = "2030-01-10T12:00:00-03:00"

test("warns when the last backup is more than two days older than the data", () => {
  expect(backupIsLate({ readAt, backup: { read_at: "2030-01-08T12:30:00-03:00", failing: true } })).toBe(false)
  expect(backupIsLate({ readAt, backup: { read_at: "2030-01-08T11:30:00-03:00", failing: false } })).toBe(true)
})

test("warns when the first backup fails, but not before it or without a folder", () => {
  expect(backupIsLate({ readAt, backup: { read_at: null, failing: true } })).toBe(true)
  expect(backupIsLate({ readAt, backup: { read_at: null, failing: false } })).toBe(false)
  expect(backupIsLate({ readAt, backup: null })).toBe(false)
  expect(backupIsLate({ readAt })).toBe(false)
})
