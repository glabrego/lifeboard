<script lang="ts">
  import { completion } from "../lib/completion.svelte"
  import { vanish } from "../lib/motion"
  import type { ProjectTask } from "../lib/tasks"
  import Check from "./Check.svelte"

  let { tasks }: { tasks: ProjectTask[] } = $props()
</script>

<ul class="pills">
  {#each tasks as task (task.id)}<li transition:vanish><Check {task} pill /></li>{/each}
</ul>
{#each tasks as { id } (id)}
  {const problem = $derived(completion.problems.get(id))}
  {#if problem}<p class="problem" role="alert">{problem.name}: {problem.message}</p>{/if}
{/each}
