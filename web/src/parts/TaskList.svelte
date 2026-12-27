<script lang="ts">
  import { dayAndDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl, parseInline } from "../lib/markdown"
  import { lateness, priorityName, withoutTags, type ProjectTask } from "../lib/tasks"
  import EntryText from "./EntryText.svelte"
  import Text from "./Text.svelte"

  let { tasks, dated = false, done = false }: { tasks: ProjectTask[], dated?: boolean, done?: boolean } = $props()

  const about = (task: ProjectTask) =>
    done ? [] : [ priorityName(task), lateness(task, lifeboard.today) ].filter((part) => part !== null)
</script>

<ul class={[ "tasks", { done } ]}>
  {#each tasks as task (task.id)}
    <li>
      <p>{#if done}<span class="visually-hidden">Concluída: </span>{/if}<Text text={withoutTags(parseInline(task.text))} /></p>
      <small>
        {#if dated}{dayAndDate(task.due_on!)} · {/if}<a href={noteUrl(lifeboard.copy?.vault ?? "", task.project.name)}>{task.project.name}</a>{#each about(task) as part (part)}{" · "}{part}{/each}
      </small>
      {#if task.description && !done}
        <details>
          <summary>Detalhes</summary>
          <div class="log"><EntryText text={task.description} /></div>
        </details>
      {/if}
    </li>
  {/each}
</ul>
