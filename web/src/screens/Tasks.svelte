<script lang="ts">
  import { count } from "../lib/coffee"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { unfold } from "../lib/motion"
  import { doneOn, isDayOff, openTasks, upcoming } from "../lib/tasks"
  import Events from "../parts/Events.svelte"
  import TaskList from "../parts/TaskList.svelte"
  import TaskNotices from "../parts/TaskNotices.svelte"

  const DAYS = 7
  const today = $derived(lifeboard.today)
  const open = $derived(openTasks(lifeboard.tasks, today, isDayOff(today, lifeboard.daysByDate.get(today))))
  const done = $derived(doneOn(lifeboard.tasks, today))
  const next = $derived(upcoming(lifeboard.tasks, today, DAYS))
</script>

<h1>Tarefas</h1>
<p class="about total">
  {count(open.total, "aberta", "abertas")} hoje, {count(done.length, "concluída", "concluídas")}.
  {#if open.hidden}{open.hidden === 1 ? "1 de trabalho ficou" : `${open.hidden} de trabalho ficaram`} de fora, porque hoje não é dia útil.{/if}
</p>
<TaskNotices shown={[ ...open.once, ...open.routines, ...done, ...next ]} />

<Events />

{#if open.once.length}
  <section transition:unfold>
    <h2>Hoje <span>{open.once.length}</span></h2>
    <TaskList tasks={open.once} />
  </section>
{/if}
{#if open.routines.length}
  <section transition:unfold>
    <h2>Rotinas <span>{open.routines.length}</span></h2>
    <TaskList tasks={open.routines} />
  </section>
{/if}
{#if done.length}
  <section transition:unfold>
    <h2>Concluídas hoje <span>{done.length}</span></h2>
    <TaskList tasks={done} done />
  </section>
{/if}
{#if next.length}
  <section transition:unfold>
    <h2>Próximos {DAYS} dias <span>{next.length}</span></h2>
    <TaskList tasks={next} dated />
  </section>
{/if}
