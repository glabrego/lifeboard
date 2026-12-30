<script lang="ts">
  import { tick } from "svelte"
  import { completion } from "../lib/completion.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayName, nameOf, priorityName, type ProjectTask } from "../lib/tasks"

  // Alone it is only the circle. As a pill, it also has the name.
  let { task, pill = false }: { task: ProjectTask, pill?: boolean } = $props()

  const done = $derived(task.status === "done")
  const name = $derived(nameOf(task))
  const saving = $derived(completion.saving.has(task.id))
  const priority = $derived(priorityName(task))

  // The task goes to another list. Whoever uses a keyboard follows it.
  async function toggle({ currentTarget }: MouseEvent) {
    // Afterwards another task may be in this place.
    const { id } = task
    const focused = document.activeElement === currentTarget
    await completion.toggle(task)
    await tick()
    if (focused) document.querySelector<HTMLElement>(`[data-task="${id}"]:not([inert] *)`)?.focus()
  }
</script>

<button class={[ pill ? "pill" : "check", { done } ]} data-task={task.id} aria-label="{done ? "Reabrir" : "Concluir"} {name}{priority ? `, ${priority}` : ""}"
  aria-disabled={saving} aria-busy={saving} disabled={lifeboard.offline} onclick={toggle}>
  <i class={[ "ring", task.priority ]}></i>
  {#if pill}<span>{name}{#if !done && task.due_on && task.due_on > lifeboard.today}<small>{dayName(task.due_on, lifeboard.today)}</small>{/if}</span>{/if}
</button>
