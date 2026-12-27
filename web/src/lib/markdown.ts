// The Markdown that appears in the log, as data for the components to draw.
// It never becomes HTML, so nothing written in a note can run here.
export type Inline = (string | Part)[]
export type Part =
  | { link: string, text: Inline }
  | { note: string, text: Inline }
  | { strong: Inline } | { em: Inline } | { mark: Inline }
  | { code: string } | { tag: string }

export type Block = { text: Inline } | { item: Inline, depth: number } | { quote: Inline } | { code: string }

const TOKEN = new RegExp([
  /\\(?<escaped>[!-/:-@[-`{-~])/u,
  /`(?<code>[^`]+)`/u,
  /!?\[\[(?<note>.+?)\]\]/u,
  /\[(?<label>(?:[^[\]]|\\.|\[[^[\]]*\])+)\]\((?<target>(?:[^\s()]|\([^\s()]*\))+)\)/u,
  /(?<url>https?:\/\/[^\s<>()]*[^\s<>().,;:!?])/u,
  /\*\*(?<strong>.+?)\*\*/u,
  /(?<![\p{L}\p{N}*])\*(?<em>[^\s*](?:[^*]*[^\s*])?)\*(?![\p{L}\p{N}*])/u,
  /==(?<mark>.+?)==/u,
  /(?<![^\s(])#(?<tag>[\p{L}\p{N}_/-]*[\p{L}_][\p{L}\p{N}_/-]*)/u
].map((pattern) => pattern.source).join("|"), "gu")

export function parseInline(text: string): Inline {
  const parts: Inline = []
  const add = (part: string | Part) => {
    if (part === "") return
    if (typeof part === "string" && typeof parts.at(-1) === "string") parts.push(parts.pop() + part)
    else parts.push(part)
  }

  let position = 0
  for (const match of text.matchAll(TOKEN)) {
    add(text.slice(position, match.index))
    add(part(match.groups!))
    position = match.index + match[0].length
  }
  add(text.slice(position))
  return parts
}

function part(groups: Record<string, string | undefined>): string | Part {
  const { escaped, code, note, label, target, url, strong, em, mark, tag } = groups
  if (escaped) return escaped
  if (code) return { code }
  if (note) {
    const [ name = "", alias ] = note.split("|").map((side) => side.trim())
    return { note: name, text: [ alias || name ] }
  }
  if (label && target) return link(parseInline(label), target)
  if (url) return { link: url, text: [ url ] }
  if (strong) return { strong: parseInline(strong) }
  if (em) return { em: parseInline(em) }
  if (mark) return { mark: parseInline(mark) }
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
export const plain = (text: Inline): string => text.map((part) => {
  if (typeof part === "string") return part
  if ("text" in part) return plain(part.text)
  if ("code" in part) return part.code
  if ("tag" in part) return `#${part.tag}`
  return plain("strong" in part ? part.strong : "em" in part ? part.em : part.mark)
}).join("")

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = []
  let code: string[] | undefined

  for (const line of text.split("\n")) {
    const fence = /^\s*```/.test(line)
    if (code) {
      if (!fence) code.push(line)
      else { blocks.push({ code: code.join("\n") }); code = undefined }
    } else if (fence) {
      code = []
    } else {
      const item = line.match(/^(\s+)[-*] (.*)$/)
      const quote = line.match(/^\s*> ?(.*)$/)
      if (item) blocks.push({ item: parseInline(item[2]!), depth: Math.max(Math.floor(item[1]!.replaceAll("\t", "  ").length / 2), 1) })
      else if (quote) blocks.push({ quote: parseInline(quote[1]!) })
      else if (line.trim()) blocks.push({ text: parseInline(line.trim()) })
    }
  }
  if (code) blocks.push({ code: code.join("\n") })
  return blocks
}

export const noteUrl = (vault: string, note: string) =>
  `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(note)}`
