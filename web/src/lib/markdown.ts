// The Markdown that appears in the log, as data for the components to draw.
// It never becomes HTML, so nothing written in a note can run here.
export type Inline = (string | Part)[]
export type Part =
  | { link: string, text: Inline }
  | { note: string, text: Inline }
  | { strong: Inline } | { em: Inline } | { mark: Inline }
  | { code: string } | { tag: string } | { covered: Inline }

export type Block = { text: Inline } | { item: Inline, depth: number } | { quote: Inline } | { code: string }

// A text between two "||", as in Discord, is covered until he taps it. Code and
// what is escaped are skipped, and two "||" with nothing between them are text.
const SKIPPED = /\\(?:.|$)|`[^`]+`/u.source
const EMPTY = /\|\|\s*\|{2,}/u.source
const WORDS = `(?:${SKIPPED}|${/`(?![^`]+`)|[^`\\]/u.source})+?`
const covered = (end: RegExp) => new RegExp(`${SKIPPED}|${EMPTY}|\\|\\|(${WORDS})(?:${end.source})`, "gu")
const COVERED = covered(/\|\|/u)
// While a message is written, the end may not have arrived yet.
const GROWING = covered(/\|\||\|?$/u)
// Around the number of a covered text while the other marks are read.
const COVER = "\uE000"

const TOKEN = new RegExp([
  /\\(?<escaped>[!-/:-@[-`{-~])/u,
  /`(?<code>[^`]+)`/u,
  /\uE000(?<cover>\d+)\uE000/u,
  /!?\[\[(?<note>.+?)\]\]/u,
  /\[(?<label>(?:[^[\]]|\\.|\[[^[\]]*\])+)\]\((?<target>(?:[^\s()\uE000]|\([^\s()\uE000]*\))+)\)/u,
  /(?<url>https?:\/\/[^\s<>()\uE000]*[^\s<>().,;:!?\uE000])/u,
  /\*\*(?<strong>.+?)\*\*/u,
  /(?<![\p{L}\p{N}*])\*(?<em>[^\s*](?:[^*]*[^\s*])?)\*(?![\p{L}\p{N}*])/u,
  /==(?<mark>.+?)==/u,
  /(?<![^\s(])#(?<tag>[\p{L}\p{N}_/-]*[\p{L}_][\p{L}\p{N}_/-]*)/u
].map((pattern) => pattern.source).join("|"), "gu")

// Covered texts are found before the other marks, so that none of them, even a
// misplaced one, can show what is inside.
export function parseInline(text: string, growing = false): Inline {
  const hidden: Inline[] = []
  return parse(text.replace(growing ? GROWING : COVERED, (whole, words?: string) =>
    words ? `${COVER}${hidden.push(parseInline(words)) - 1}${COVER}` : whole), hidden)
}

function parse(text: string, hidden: Inline[]): Inline {
  const parts: Inline = []
  const add = (part: string | Part) => {
    if (part === "") return
    if (typeof part === "string" && typeof parts.at(-1) === "string") parts.push(parts.pop() + part)
    else parts.push(part)
  }

  let position = 0
  for (const match of text.matchAll(TOKEN)) {
    add(text.slice(position, match.index))
    add(part(match.groups!, hidden))
    position = match.index + match[0].length
  }
  add(text.slice(position))
  return parts
}

function part(groups: Record<string, string | undefined>, hidden: Inline[]): string | Part {
  const { escaped, code, cover, note, label, target, url, strong, em, mark, tag } = groups
  if (escaped) return escaped
  if (code) return { code }
  if (cover) return { covered: hidden[Number(cover)] ?? [] }
  if (note) {
    const [ name = "", alias ] = note.split("|").map((side) => side.trim())
    return { note: name, text: [ alias || name ] }
  }
  if (label && target) return link(parse(label, hidden), target)
  if (url) return { link: url, text: [ url ] }
  if (strong) return { strong: parse(strong, hidden) }
  if (em) return { em: parse(em, hidden) }
  if (mark) return { mark: parse(mark, hidden) }
  return { tag: tag! }
}

// What isn't a web address is a note. Other kinds of address, such as
// "javascript:", never become links.
function link(text: Inline, target: string): Part {
  if (/^(https?:\/\/|mailto:|obsidian:\/\/)/i.test(target)) return { link: target, text }
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return { em: text }
  return { note: decode(target).replace(/\.md$/, ""), text }
}

function decode(target: string): string {
  try { return decodeURIComponent(target) } catch { return target }
}

// Only the words, for titles and other places without links.
export const plain = (text: Inline, cover = "▒▒▒"): string => text.map((part) => {
  if (typeof part === "string") return part
  if ("text" in part) return plain(part.text, cover)
  if ("code" in part) return part.code
  if ("tag" in part) return `#${part.tag}`
  if ("covered" in part) return cover
  return plain("strong" in part ? part.strong : "em" in part ? part.em : part.mark, cover)
}).join("")

export function parseBlocks(text: string, growing = false): Block[] {
  const blocks: Block[] = []
  const lines = text.split("\n")
  let code: string[] | undefined

  for (const [ i, line ] of lines.entries()) {
    const inline = (words: string) => parseInline(words, growing && i === lines.length - 1)
    const fence = /^\s*```/.test(line)
    if (code) {
      if (!fence) code.push(line)
      else { blocks.push({ code: code.join("\n") }); code = undefined }
    } else if (fence) {
      code = []
    } else {
      const item = line.match(/^(\s*)[-*] (.*)$/)
      const quote = line.match(/^\s*> ?(.*)$/)
      if (item) blocks.push({ item: inline(item[2]!), depth: Math.max(Math.floor(item[1]!.replaceAll("\t", "  ").length / 2), 1) })
      else if (quote) blocks.push({ quote: inline(quote[1]!) })
      else if (line.trim()) blocks.push({ text: inline(line.trim()) })
    }
  }
  if (code) blocks.push({ code: code.join("\n") })
  return blocks
}

export const noteUrl = (vault: string, note: string) =>
  `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(note)}`
