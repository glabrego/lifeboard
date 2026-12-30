<script lang="ts">
  import { count } from "../lib/coffee"
  import type { Project } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { noteUrl } from "../lib/markdown"
  import { unfold } from "../lib/motion"
  import { ofProject, projectPath, type ProjectTask } from "../lib/tasks"
  import { beside } from "../lib/wide"
  import NewTask from "../parts/NewTask.svelte"
  import Pills from "../parts/Pills.svelte"
  import TaskList from "../parts/TaskList.svelte"
  import TaskNotices from "../parts/TaskNotices.svelte"
  import TaskRow from "../parts/TaskRow.svelte"

  let { project }: { project: Project } = $props()

  const tasks = $derived(ofProject(lifeboard.tasks, project.id, lifeboard.today))
  const area = $derived(lifeboard.projects.find(({ id }) => id === project.area_id))
  const inside = $derived(lifeboard.projects.filter(({ area_id, archived }) => area_id === project.id && !archived))
  let creating = $state(false)
  // Hundreds in an area, so they are drawn when he opens them.
  let history = $state(false)
</script>

{#snippet some(name: string, list: ProjectTask[], dated = false)}
  {#if list.length}
    <section transition:unfold>
      <h2>{name} <span>{list.length}</span></h2>
      <ul class="todo">{#each list as task (task.id)}<TaskRow {task} {dated} />{/each}</ul>
    </section>
  {/if}
{/snippet}

<a class="back" href="/tarefas">Tarefas</a>
<h1>{project.name}</h1>
<p class="about total">
  {#if area}<a href={projectPath(area)}>{area.name}</a>{:else}{project.kind === "area" ? "Área" : "Projeto"}{/if} · {count(tasks.open, "aberta", "abertas")}, {count(tasks.done.length, "concluída", "concluídas")}{project.archived ? ". Arquivado" : ""}
</p>
<p class="actions">
  {#if !project.archived}<button class="main" disabled={lifeboard.offline} onclick={() => { creating = true }}>Nova tarefa</button>{/if}
  <a class="button" href={noteUrl(lifeboard.copy?.vault ?? "", project.name)}>Abrir a nota</a>
</p>
<!-- Beside the tasks, they have the notices. -->
{#if !beside.current}<TaskNotices shown={lifeboard.tasks.filter((task) => task.project.id === project.id)} />{/if}

{#if inside.length}
  <section>
    <h2>Projetos <span>{inside.length}</span></h2>
    <ul class="rows">
      {#each inside as other (other.id)}
        <li><a href={projectPath(other)}><strong>{other.name}</strong><span>{count(lifeboard.tasks.filter((task) => task.project.id === other.id && task.status === "open").length, "aberta", "abertas")}</span></a></li>
      {/each}
    </ul>
  </section>
{/if}
{@render some("Atrasadas", tasks.late, true)}
{@render some("Hoje", tasks.today)}
{@render some("Depois", tasks.later, true)}
{@render some("Sem data", tasks.undated)}
{#if tasks.routines.length}
  <section transition:unfold>
    <h2>Rotinas <span>{tasks.routines.length}</span></h2>
    <Pills tasks={tasks.routines} />
  </section>
{/if}
{#if tasks.done.length}
  <details class="fold" bind:open={history}>
    <summary>Concluídas <span>{tasks.done.length}</span></summary>
    {#if history}<TaskList tasks={tasks.done} dated />{/if}
  </details>
{/if}

{#if creating}<NewTask {project} close={() => { creating = false }} />{/if}
