<script lang="ts">
  import { tick } from "svelte"
  import { completion } from "../lib/completion.svelte"
  import { dayAndDate } from "../lib/dates"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl, parseInline } from "../lib/markdown"
  import { unfold } from "../lib/motion"
  import { lateness, priorityName, withoutTags, type ProjectTask } from "../lib/tasks"
  import EntryText from "./EntryText.svelte"
  import Text from "./Text.svelte"

  let { tasks, dated = false, done = false }: { tasks: ProjectTask[], dated?: boolean, done?: boolean } = $props()

  // A task is in two lists for a moment, while it moves.
  const list = $props.id()

  // What was done on other days is history.
  const changeable = $derived(!done || tasks.every((task) => task.done_on === lifeboard.today))

  const about = (task: ProjectTask) =>
    done ? [] : [ priorityName(task), lateness(task, lifeboard.today) ].filter((part) => part !== null)

  // The task leaves this list. Whoever uses a keyboard follows it to the other.
  async function toggle(task: ProjectTask, button: HTMLButtonElement) {
    const focused = document.activeElement === button
    await completion.toggle(task)
    await tick()
    if (focused) document.querySelector<HTMLElement>(`li:not([inert]) > [data-task="${task.id}"]`)?.focus()
  }
</script>

<ul class={[ "tasks", { done, changeable } ]}>
  {#each tasks as task (task.id)}
    <li transition:unfold>
      {#if changeable}
        <button class="check" data-task={task.id} id="{list}-check-{task.id}" aria-label={done ? "Reabrir" : "Concluir"} aria-labelledby="{list}-check-{task.id} {list}-{task.id}"
          aria-disabled={completion.saving.has(task.id)} aria-busy={completion.saving.has(task.id)} disabled={lifeboard.offline}
          onclick={(event) => toggle(task, event.currentTarget)}></button>
      {/if}
      <p id="{list}-{task.id}">{#if done && !changeable}<span class="visually-hidden">Concluída: </span>{/if}<Text text={withoutTags(parseInline(task.text))} /></p>
      <small>
        {#if dated}{dayAndDate(task.due_on!)} · {/if}<a href={noteUrl(lifeboard.copy?.vault ?? "", task.project.name)}>{task.project.name}</a>{#each about(task) as part (part)}{" · "}{part}{/each}
      </small>
      {#if task.description && !done}
        <details>
          <summary>Detalhes</summary>
          <div class="log"><EntryText text={task.description} /></div>
        </details>
      {/if}
      {#if completion.problems.has(task.id)}<p class="problem" role="alert">{completion.problems.get(task.id)?.message}</p>{/if}
    </li>
  {/each}
</ul>
