import { expect, test } from "vitest"
import { noteUrl, parseBlocks, parseInline, plain, type Inline } from "../src/lib/markdown"

test("links to notes, with or without another name", () => {
  expect(parseInline("Com [[Fulano de Tal|Fulano]].")).toEqual([ "Com ", { note: "Fulano de Tal", text: [ "Fulano" ] }, "." ])
  expect(parseInline("[[Docker#Comandos]]")).toEqual([ { note: "Docker#Comandos", text: [ "Docker#Comandos" ] } ])
  expect(parseInline("[a \\[A\\]](Pasta/Nota%20%5BA%5D.md)")).toEqual([ { note: "Pasta/Nota [A]", text: [ "a [A]" ] } ])
  expect(noteUrl("meu vault", "Café & pão")).toBe("obsidian://open?vault=meu%20vault&file=Caf%C3%A9%20%26%20p%C3%A3o")
})

test("links to the web", () => {
  expect(parseInline("[nome *aqui*](https://example.com/a_(b));"))
    .toEqual([ { link: "https://example.com/a_(b)", text: [ "nome ", { em: [ "aqui" ] } ] }, ";" ])
  expect(parseInline("Veja https://example.com/x."))
    .toEqual([ "Veja ", { link: "https://example.com/x", text: [ "https://example.com/x" ] }, "." ])
})

test("other kinds of address never become links", () => {
  expect(parseInline("[clique](javascript:alert)")).toEqual([ { em: [ "clique" ] } ])
  expect(parseInline("<script>")).toEqual([ "<script>" ])
})

test("tags need a letter and a space before them", () => {
  expect(parseInline("PR #627, c#d #log/cafe")).toEqual([ "PR #627, c#d ", { tag: "log/cafe" } ])
})

test("code stays as it is", () => {
  expect(parseInline("`[[a]] **b** #c` **b** 2*3*4 ==m=="))
    .toEqual([ { code: "[[a]] **b** #c" }, " ", { strong: [ "b" ] }, " 2*3*4 ", { mark: [ "m" ] } ])
})

test("lists, quotes and code under an entry", () => {
  expect(parseBlocks("Um:\n\t- dois\n\t\t- três\n  > fala\n```ruby\nif a\n  b\n```\nfim")).toEqual([
    { text: [ "Um:" ] }, { item: [ "dois" ], depth: 1 }, { item: [ "três" ], depth: 2 }, { quote: [ "fala" ] },
    { code: "if a\n  b" }, { text: [ "fim" ] }
  ])
})

test("keeps the lines of a block of code as they are, the empty ones too", () => {
  expect(parseBlocks("```\n\na  \n\n\n  #b\n\n```")).toEqual([ { code: "\na  \n\n\n  #b\n" } ])
})

test("covers what is between two ||, with the other marks inside and around it", () => {
  expect(parseInline("Quem? ||**Sirius** [Black](https://example.com) | `x`||."))
    .toEqual([ "Quem? ", { covered: [ { strong: [ "Sirius" ] }, " ", { link: "https://example.com", text: [ "Black" ] }, " | ", { code: "x" } ] }, "." ])
  expect(parseInline("**É ||*ele*||** [||a||](https://example.com)"))
    .toEqual([ { strong: [ "É ", { covered: [ { em: [ "ele" ] } ] } ] }, " ", { link: "https://example.com", text: [ { covered: [ "a" ] } ] } ])
})

test("a misplaced mark doesn't show what is covered", () => {
  expect(parseInline("**É ||Sirius** Black||")).toEqual([ "**É ", { covered: [ "Sirius** Black" ] } ])
  expect(parseInline("https://example.com/a||Sirius||")).toEqual([ { link: "https://example.com/a", text: [ "https://example.com/a" ] }, { covered: [ "Sirius" ] } ])
  expect(parseInline("\uE0007\uE000")).toEqual([ { covered: [] } ])
})

test("covers the end of a text that is still growing", () => {
  const whole = "Quem é?\n**Resposta:** ||Sirius \\| `Black` | [ele](https://example.com)|| fim"
  const start = whole.indexOf("||") + 3
  for (let end = start; end <= whole.length; end += 1) {
    const line = parseBlocks(whole.slice(0, end), true)[1] as { text: Inline }
    expect(plain(line.text), whole.slice(0, end)).toBe(`Resposta: ▒▒▒${whole.slice(0, end).split(")||")[1]?.trimEnd() ?? ""}`)
  }
  // Only the last line can still end, and code has nothing to cover.
  expect(parseBlocks("a || b\nfim", true)).toEqual([ { text: [ "a || b" ] }, { text: [ "fim" ] } ])
  expect(parseBlocks("```\na || b", true)).toEqual([ { code: "a || b" } ])
  expect(parseBlocks("a || b")).toEqual([ { text: [ "a || b" ] } ])
})

test("long texts with many bars are read at once", () => {
  const start = performance.now()
  for (const text of [ "||", "|| ", "||a", "|| ` ", "||\\", "|| `a` " ]) {
    for (const growing of [ false, true ]) parseInline(text.repeat(100_000 / text.length), growing)
    parseInline(`||${text.slice(2)}${"a ".repeat(50_000)}`)
  }
  expect(performance.now() - start).toBeLessThan(2000)
})
