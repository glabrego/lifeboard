<script lang="ts">
  import type { Snippet } from "svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { unfold } from "../lib/motion"
  import { doneOn, isDayOff, nameOf, openTasks, projectPath, summary, upcoming } from "../lib/tasks"
  import { tasksView } from "../lib/tasks-view.svelte"
  import { beside } from "../lib/wide"
  import Check from "../parts/Check.svelte"
  import NextTask from "../parts/NextTask.svelte"
  import Pills from "../parts/Pills.svelte"
  import TaskGroups from "../parts/TaskGroups.svelte"
  import TaskNotices from "../parts/TaskNotices.svelte"
  import TaskRow from "../parts/TaskRow.svelte"

  // With room for two columns, an open project takes the place of the second one.
  let { project }: { project?: Snippet } = $props()

  const DAYS = 7
  const today = $derived(lifeboard.today)
  const open = $derived(openTasks(lifeboard.tasks, today, isDayOff(today, lifeboard.daysByDate.get(today))))
  const next = $derived(tasksView.next(open.once))
  const others = $derived(open.once.filter((task) => task !== next))
  const anyLate = $derived(open.once.some(({ due_on }) => due_on! < today))
  const late = $derived(tasksView.apart ? others.filter(({ due_on }) => due_on! < today) : [])
  const now = $derived(tasksView.apart ? others.filter(({ due_on }) => due_on === today) : others)
  const done = $derived(doneOn(lifeboard.tasks, today))
  const soon = $derived(upcoming(lifeboard.tasks, today, DAYS))

  // Undoing the only one in it finds it as it was.
  let ahead = $state(false)
</script>

{#snippet choice()}
  {#if anyLate}
    <label class="switch">Atrasadas separadas <input type="checkbox" role="switch" checked={tasksView.apart} onchange={({ currentTarget }) => tasksView.separate(currentTarget.checked)}></label>
  {/if}
{/snippet}

{#snippet rest()}
  {#if late.length}
    <section transition:unfold>
      <h2>Atrasadas <span>{late.length}</span></h2>
      <TaskGroups tasks={late} list="late" dated />
    </section>
  {/if}
  {#if soon.length}
    <details class="fold" bind:open={ahead}>
      <summary>Próximos {DAYS} dias <span>{soon.length}</span></summary>
      <ul class="todo">{#each soon as task (task.id)}<TaskRow {task} dated placed />{/each}</ul>
    </details>
  {/if}
  <a class="fold" href="/tarefas/projetos">Todos os projetos</a>
  {#if done.length}
    <section transition:unfold>
      <h2>Concluídas hoje <span>{done.length}</span></h2>
      <ul class="todo">
        {#each done.filter(({ recurrence }) => !recurrence) as task (task.id)}
          <li class="done" transition:unfold><Check {task} /><p>{nameOf(task)}</p><small><a href={projectPath(task.project)}>{task.project.name}</a></small></li>
        {/each}
      </ul>
      <Pills tasks={done.filter(({ recurrence }) => recurrence)} />
    </section>
  {/if}
{/snippet}

<div class="to-do">
  <div>
    <h1>Tarefas</h1>
    <p class="about total">
      {summary(open.once, open.routines, today)}.
      {#if open.hidden}{open.hidden === 1 ? "1 de trabalho ficou" : `${open.hidden} de trabalho ficaram`} de fora, porque hoje não é dia útil.{/if}
    </p>
    <TaskNotices shown={project ? lifeboard.tasks : [ ...open.once, ...open.routines, ...done, ...soon ]} />

    {#if next}
      {#key next.id}<NextTask task={next} skip={others.length ? () => tasksView.skip(next, open.once) : undefined} />{/key}
    {/if}
    {#if open.routines.length}
      <section transition:unfold>
        <h2>Rotinas <span>{open.routines.length}</span></h2>
        <Pills tasks={open.routines} />
      </section>
    {/if}
    {#if !beside.current || project}{@render choice()}{/if}
    {#if now.length}
      <section transition:unfold>
        <h2>{tasksView.apart || !anyLate ? "Hoje" : "Hoje e atrasadas"} <span>{now.length}</span></h2>
        <TaskGroups tasks={now} list="today" dated={!tasksView.apart} />
      </section>
    {/if}
    {#if !beside.current}{@render rest()}{/if}
  </div>
  {#if beside.current && !project}<div class="second">{@render choice()}{@render rest()}</div>{/if}
  {@render project?.()}
</div>
