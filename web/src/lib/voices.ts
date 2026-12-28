import { oneLine } from "./conversations"
import type { Message } from "./db"

// In characters. The server has the same limit, and decides.
const LONGEST_SPOKEN = 10_000

// Whether the assistant can read it aloud. What is covered is never spoken, so it doesn't count.
export function canBeSpoken({ author, state, text, questions }: Message): boolean {
  if (author !== "assistant" || state !== "done" || questions.length) return false
  const { length } = oneLine(text, false, "")
  return length > 0 && length <= LONGEST_SPOKEN
}

// "1:05"
export const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`
