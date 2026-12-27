import { expect, test } from "vitest"
import { noteUrl, parseBlocks, parseInline } from "../src/lib/markdown"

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
