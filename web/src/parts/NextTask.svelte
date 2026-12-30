<script lang="ts">
  import { completion } from "../lib/completion.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl } from "../lib/markdown"
  import { unfold } from "../lib/motion"
  import { lateness, nameOf, projectPath, type ProjectTask } from "../lib/tasks"
  import Check from "./Check.svelte"
  import Postpone from "./Postpone.svelte"
  import TaskDetails from "./TaskDetails.svelte"

  // Skipping shows another one, when there is any.
  let { task, skip }: { task: ProjectTask, skip?: () => void } = $props()

  const id = $props.id()
  const late = $derived(lateness(task, lifeboard.today))
  let open = $state(false)
  let postponing = $state(false)
</script>

<section class="next" aria-labelledby="next">
  <h2 id="next">Em seguida</h2>
  <div>
    <Check {task} />
    <button class="name" aria-expanded={open} aria-controls={id} onclick={() => { open = !open }}>{nameOf(task)}</button>
    <small><a href={projectPath(task.project)}>{task.project.name}</a>{late ? ` · ${late}` : ""}</small>
    {#if completion.problems.has(task.id)}<p class="problem" role="alert">{completion.problems.get(task.id)?.message}</p>{/if}
    {#if open}
      <div class="inside" {id} transition:unfold>
        <TaskDetails {task} />
        <p><a href={noteUrl(lifeboard.copy?.vault ?? "", task.project.name)}>Editar no Obsidian</a></p>
      </div>
    {/if}
    <p class="actions">
      <button disabled={lifeboard.offline} onclick={() => { postponing = true }}>Adiar</button>
      {#if skip}<button onclick={skip}>Ver outra</button>{/if}
    </p>
  </div>
  {#if postponing}<Postpone {task} close={() => { postponing = false }} />{/if}
</section>
