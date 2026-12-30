<script lang="ts">
  import { parseInline } from "../lib/markdown"
  import { linksIn, type ProjectTask } from "../lib/tasks"
  import EntryText from "./EntryText.svelte"
  import Text from "./Text.svelte"

  let { task }: { task: ProjectTask } = $props()

  const links = $derived(linksIn(parseInline(task.text)))
</script>

{#if task.description}<div class="log"><EntryText text={task.description} /></div>{/if}
{#if links.length}<p class="links">{#each links as link, i (i)}<Text text={[ link ]} />{/each}</p>{/if}
