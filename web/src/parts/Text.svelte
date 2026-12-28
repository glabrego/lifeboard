<script lang="ts">
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { tagName } from "../lib/log"
  import { noteUrl, type Inline } from "../lib/markdown"
  import Spoiler from "./Spoiler.svelte"
  import Self from "./Text.svelte"

  let { text }: { text: Inline } = $props()

  function notePath(note: string) {
    const coffee = lifeboard.coffeesByNote.get(note)
    return coffee ? `/cafes/${coffee.id}` : noteUrl(lifeboard.copy?.vault ?? "", note)
  }
</script>

<!-- No line breaks between the parts: they would show up as spaces. -->
{#each text as part, i (i)}{#if typeof part === "string"}{part}{:else if "link" in part}<a href={part.link} target="_blank" rel="noreferrer"><Self text={part.text} /></a>{:else if "note" in part}<a href={notePath(part.note)}><Self text={part.text} /></a>{:else if "tag" in part}<span class="tag">{tagName(part.tag)}</span>{:else if "code" in part}<code>{part.code}</code>{:else if "strong" in part}<strong><Self text={part.strong} /></strong>{:else if "em" in part}<em><Self text={part.em} /></em>{:else if "covered" in part}<Spoiler><Self text={part.covered} /></Spoiler>{:else}<mark><Self text={part.mark} /></mark>{/if}{/each}
