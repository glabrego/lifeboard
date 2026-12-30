<script lang="ts">
  import { completion } from "../lib/completion.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl } from "../lib/markdown"
  import { unfold } from "../lib/motion"
  import { dayName, nameOf, projectPath, type ProjectTask } from "../lib/tasks"
  import Check from "./Check.svelte"
  import Postpone from "./Postpone.svelte"
  import TaskDetails from "./TaskDetails.svelte"

  let { task, dated = false, placed = false }: { task: ProjectTask, dated?: boolean, placed?: boolean } = $props()

  const id = $props.id()
  let open = $state(false)
  let postponing = $state(false)
</script>

<li transition:unfold>
  <Check {task} />
  <button class="name" aria-expanded={open} aria-controls={id} onclick={() => { open = !open }}>{nameOf(task)}</button>
  {#if dated && task.due_on}<time datetime={task.due_on}>{dayName(task.due_on, lifeboard.today)}</time>{/if}
  {#if placed}<small><a href={projectPath(task.project)}>{task.project.name}</a></small>{/if}
  {#if completion.problems.has(task.id)}<p class="problem" role="alert">{completion.problems.get(task.id)?.message}</p>{/if}
  {#if open}
    <div class="inside" {id} transition:unfold>
      <TaskDetails {task} />
      <p class="actions">
        {#if !task.recurrence}<button disabled={lifeboard.offline} onclick={() => { postponing = true }}>{task.due_on ? "Adiar" : "Escolher o dia"}</button>{/if}
        <a class="button" href={noteUrl(lifeboard.copy?.vault ?? "", task.project.name)}>Editar no Obsidian</a>
      </p>
    </div>
  {/if}
  {#if postponing}<Postpone {task} close={() => { postponing = false }} />{/if}
</li>
