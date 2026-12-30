<script lang="ts">
  import { unfold } from "../lib/motion"
  import { byArea, projectPath, type ProjectTask } from "../lib/tasks"
  import { tasksView } from "../lib/tasks-view.svelte"
  import { router } from "../lib/router.svelte"
  import TaskRow from "./TaskRow.svelte"

  // The list has a name, because an area can be folded in one and not in another.
  let { tasks, list, dated = false }: { tasks: ProjectTask[], list: string, dated?: boolean } = $props()

  const current = (path: string) => router.path === path ? "page" : undefined
</script>

{#each byArea(tasks) as { area, count, projects } (area.id)}
  {const key = $derived(`${list}-${area.id}`)}
  {const folded = $derived(tasksView.folded(key))}
  <div class="area" transition:unfold>
    <h3>
      <a href={projectPath(area)} aria-current={current(projectPath(area))}>{area.name}</a>
      <button aria-expanded={!folded} aria-label="{area.name}, {count}" onclick={() => tasksView.fold(key)}><span>{count}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg></button>
    </h3>
    {#if !folded}
      <div transition:unfold>
        {#each projects as { project, tasks } (project.id)}
          <div transition:unfold>
            {#if project.id !== area.id}<h4><a href={projectPath(project)} aria-current={current(projectPath(project))}>{project.name}</a></h4>{/if}
            <ul class="todo">{#each tasks as task (task.id)}<TaskRow {task} {dated} />{/each}</ul>
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/each}
