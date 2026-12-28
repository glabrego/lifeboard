import type { Command } from "./db"
import { fold } from "./search"

// Hermes takes "-" and "_" as the same.
const sameDashes = (name: string) => name.replaceAll("_", "-")
const simple = (name: string) => sameDashes(fold(name))

// What he typed of a name, from the text and the selection of the field. Null when it
// isn't one: a path has another slash, and after a space the name is done.
export function typedName(text: string, start: number, end: number): string | null {
  const word = firstWord(text)
  if (!word.startsWith("/") || word.includes("/", 1) || start !== end || start < 1 || start > word.length) return null
  return word.slice(1)
}

const firstWord = (text: string) => /^\S*/.exec(text)![0]

export interface Listed { command: Command, name: string, aliases: string[] }

// Does the slow part only once: in order, and ready to be compared.
export function index(commands: Command[]): Listed[] {
  return commands.map((command) => ({ command, name: simple(command.name), aliases: command.aliases.map(simple) }))
    .sort((a, b) => a.command.kind === b.command.kind ? (a.name < b.name ? -1 : 1) : a.command.kind === "command" ? -1 : 1)
}

export function find(list: Listed[], typed: string): Command[] {
  const start = simple(typed)
  const groups: Command[][] = [ [], [], [], [] ]
  for (const { command, name, aliases } of list) {
    const group = name === start ? 0 : name.startsWith(start) ? 1 : name.includes(start) ? 2 : aliases.some((alias) => alias.startsWith(start)) ? 3 : undefined
    if (group !== undefined) groups[group]!.push(command)
  }
  return groups.flat()
}

// Whether Hermes would already find this command by what was typed.
export function isCommand({ name, aliases }: Command, typed: string): boolean {
  const exact = sameDashes(typed.toLowerCase())
  return [ name, ...aliases ].some((name) => sameDashes(name) === exact)
}

// The text with the whole name, and where the cursor goes. What came after it stays.
export function complete(text: string, name: string): { text: string, cursor: number } {
  const start = `/${name} `
  return { text: start + text.slice(firstWord(text).length).trimStart(), cursor: start.length }
}
