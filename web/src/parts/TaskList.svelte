<script lang="ts">
  import { dayAndYear } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { parseInline } from "../lib/markdown"
  import { projectPath, withoutTags, type ProjectTask } from "../lib/tasks"
  import Text from "./Text.svelte"

  // What was done, which is history. In a project the day says more than its name.
  let { tasks, dated = false }: { tasks: ProjectTask[], dated?: boolean } = $props()
</script>

<ul class="tasks">
  {#each tasks as task (task.id)}
    <li>
      <p><span class="visually-hidden">Concluída: </span><Text text={withoutTags(parseInline(task.text))} /></p>
      <small>{#if !dated}<a href={projectPath(task.project)}>{task.project.name}</a>{:else if task.done_on}{dayAndYear(task.done_on, lifeboard.today)}{/if}</small>
    </li>
  {/each}
</ul>
