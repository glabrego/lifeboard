import { oneLine, ordered, said } from "./conversations"
import type { Message } from "./db"

// What the assistant made of something he captured, for a short notice. "made" is
// false when the answer doesn't begin as the ones about something that was created.
export type Outcome = { stage: "asking" | "done", message: number, title: string, detail: string, made?: boolean }

// Null while there is nothing to tell. What came up to "after" is about something else.
export function outcome(id: number, messages: Message[], working: boolean, after = id): Outcome | null {
  // While his message waits, the assistant is still busy with another one.
  if (messages.find((message) => message.id === id)?.state !== "delivered") return null

  const answers = ordered(messages).filter((message) => message.author === "assistant" && message.id > Math.max(id, after))
  const asking = answers.findLast(({ questions }) => questions.some(({ open, text }) => open && text === null))
  if (asking) return { stage: "asking", message: asking.id, title: said(asking), detail: "" }

  const done = answers.filter(({ state }) => state === "done")
  // A file can come by itself, after the words.
  const answer = done.findLast(({ text }) => text) ?? done.at(-1)
  if (working || !answer || answers.at(-1)!.state === "writing") return null

  const [ first = "", ...rest ] = answer.text.trim().split("\n")
  return { stage: "done", message: answer.id, title: oneLine(first) || said(answer), detail: oneLine(rest.join("\n")), made: /^\*\*[^*]+\*\*$/.test(first.trim()) }
}

// A message that was sent, when it isn't known if it arrived. The files are their ids
// on the server, and "after" is the last message that this device knew.
export interface Attempt { key: string, to: string, text: string, files: number[], after: number }

// The server answers a key that it knows with the message it already has, wherever that
// is. So a key is only used again for exactly the same thing.
export const same = (a: Attempt, b: Attempt) => a.to === b.to && a.text === b.text && a.files.join() === b.files.join()
