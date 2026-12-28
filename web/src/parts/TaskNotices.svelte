<script lang="ts">
  import { onDestroy } from "svelte"
  import { completion } from "../lib/completion.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import type { ProjectTask } from "../lib/tasks"

  // The tasks on the screen show their own problems.
  let { shown }: { shown: ProjectTask[] } = $props()

  const ids = $derived(new Set(shown.map((task) => task.id)))
  const others = $derived([ ...completion.problems ].filter(([ id ]) => !ids.has(id)))

  onDestroy(() => {
    completion.problems.clear()
    completion.news = ""
  })
</script>

<p class="visually-hidden" role="status">{completion.news}</p>
{#if lifeboard.offline}<p class="about total">Para concluir ou desfazer, é preciso estar com conexão.</p>{/if}
{#each others as [ id, { name, message } ] (id)}
  <p class="problem" role="alert">{name}: {message}</p>
{/each}
