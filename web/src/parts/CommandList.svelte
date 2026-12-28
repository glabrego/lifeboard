<script lang="ts">
  import { count } from "../lib/coffee"
  import { complete, find, index, isCommand, typedName } from "../lib/commands"
  import type { Command } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"

  // What he chooses is written in the field, and never sent: some commands, such as
  // /restart, have to stay a step of their own.
  let { field, text, write }: { field: HTMLTextAreaElement | undefined, text: string, write: (text: string, cursor: number) => void } = $props()

  const all = $derived(index(lifeboard.commands))
  let box: HTMLElement | undefined = $state()
  // Goes up when the cursor moves. Until then he wasn't in the field, only his draft is.
  let moves = $state(0)
  const typed = $derived(moves && field?.value === text ? typedName(text, field.selectionStart, field.selectionEnd) : null)
  // What was typed when he closed the list. Another letter opens it again.
  let closed: string | null = $state(null)
  $effect(() => { if (typed !== closed) closed = null })
  const found = $derived(typed === null || typed === closed ? [] : find(all, typed))
  const open = $derived(found.length > 0)

  // On a phone nothing is marked, because Enter doesn't choose there.
  let keyboard = matchMedia("(hover: hover) and (pointer: fine)").matches
  let active = $derived(found && keyboard ? 0 : -1)

  // The field is only a message field again when the list closes.
  $effect(() => {
    if (!field || !open) return
    const element = field
    const attributes = { role: "combobox", "aria-expanded": "true", "aria-haspopup": "listbox", "aria-autocomplete": "list", "aria-controls": "commands" }
    for (const [ name, value ] of Object.entries(attributes)) element.setAttribute(name, value)
    return () => { for (const name of Object.keys(attributes)) element.removeAttribute(name) }
  })
  $effect(() => {
    const marked = found[active]
    if (marked) field?.setAttribute("aria-activedescendant", `command-${marked.id}`)
    else field?.removeAttribute("aria-activedescendant")
  })

  // Not scrollIntoView, which can also move the page on an iPhone.
  $effect(() => {
    const row = found.length ? box?.children[Math.max(active, 0)] as HTMLElement | undefined : undefined
    if (!box || !row) return
    box.scrollTop = Math.max(Math.min(box.scrollTop, row.offsetTop), row.offsetTop + row.offsetHeight - box.clientHeight)
  })

  function moved() { if (field && document.activeElement === field) moves += 1 }
  function away({ target }: Event) { if (open && !field?.form?.contains(target as Node)) closed = typed }

  function choose({ name }: Command) {
    const { text: whole, cursor } = complete(text, name)
    write(whole, cursor)
  }

  // Returns whether the key was for the list.
  export function pressed(event: KeyboardEvent): boolean {
    if (!open) return false
    // Safari says that the Enter that ends a composition is out of it, but keeps this code.
    if (event.isComposing || event.keyCode === 229) return true
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false

    const marked = found[Math.max(active, 0)]!
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // It is a real one, even on a phone.
      keyboard = true
      const next = event.key === "ArrowDown" ? active + 1 : Math.max(active, 0) - 1
      active = (next + found.length) % found.length
    } else if (event.key === "Escape") closed = typed
    else if (event.key === "Tab" || (event.key === "Enter" && keyboard && !isCommand(marked, typed!))) choose(marked)
    else return false
    event.preventDefault()
    return true
  }
</script>

<svelte:document onselectionchange={moved} onpointerdown={away} onfocusin={away} />

{#if open}
  <!-- Without this the tap would take the focus, and an iPhone would close the keyboard. -->
  <ul class="suggestions" id="commands" role="listbox" aria-label="Comandos" tabindex="-1" bind:this={box} onmousedown={(event) => event.preventDefault()}>
    {#each found as command, i (command.id)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li id="command-{command.id}" role="option" aria-selected={i === active} tabindex="-1" onclick={() => choose(command)}>
        <strong>/{command.name}</strong> <small>{command.hint}</small> {#if command.kind === "skill"}<em>skill</em>{/if}
        <p>{command.description}</p>
      </li>
    {/each}
  </ul>
{/if}
<p class="visually-hidden" role="status">{open ? count(found.length, "comando", "comandos") : ""}</p>
