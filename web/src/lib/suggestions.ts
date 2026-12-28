import type { Message, Question } from "./db"
import { parseInline, plain } from "./markdown"

// Something the assistant offers to do with a tap. Only these have a text of their own.
export type Suggestion = Question & { text: string }

export const suggestionsOf = ({ questions }: Pick<Message, "questions">): Suggestion[] =>
  questions.filter((question): question is Suggestion => question.text !== null)

export type Stage = "open" | "doing" | "done" | "failed" | "over"

export function stage({ open, outcome, options }: Question): Stage {
  if (outcome === "done") return "done"
  if (outcome === "running" || options.some(({ chosen }) => chosen)) return "doing"
  if (!open) return "over"
  return outcome === "failed" ? "failed" : "open"
}

// Without a result, the label of what he tapped, or of the only thing there was.
export function whatWasDone({ result, options }: Question): string {
  const option = options.find(({ chosen }) => chosen) ?? (options.length === 1 ? options[0] : undefined)
  return result || option?.label || "Feito"
}

// Whether nothing happened between these two copies of a suggestion.
export const alike = (a: Question, b: Question) => a.open === b.open && a.outcome === b.outcome && a.result === b.result

// In one line, for the list and the search. It is one paragraph, as on the screen.
export const inWords = ({ text }: Suggestion) => plain(parseInline(text)).replace(/\s+/g, " ").trim()
