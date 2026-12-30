<script lang="ts">
  import { count } from "../lib/coffee"
  import type { Project } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { projectPath } from "../lib/tasks"

  const open = $derived(Map.groupBy(lifeboard.tasks.filter(({ status }) => status === "open"), ({ project }) => project.id))
  const active = $derived(lifeboard.projects.filter(({ archived }) => !archived))
  const archived = $derived(lifeboard.projects.filter(({ archived }) => archived))
  const areas = $derived(active.filter(({ kind }) => kind === "area"))
  const loose = $derived(active.filter(({ kind, area_id }) => kind === "project" && !areas.some(({ id }) => id === area_id)))
</script>

{#snippet rows(projects: Project[])}
  <ul class="rows">
    {#each projects as project (project.id)}
      {const tasks = $derived(open.get(project.id)?.length ?? 0)}
      <li><a href={projectPath(project)}><strong>{project.name}</strong><span>{tasks ? count(tasks, "aberta", "abertas") : ""}</span></a></li>
    {/each}
  </ul>
{/snippet}

<a class="back" href="/tarefas">Tarefas</a>
<h1>Projetos</h1>
{#each areas as area (area.id)}
  <section>
    <h2>{area.name}</h2>
    {@render rows([ area, ...active.filter(({ area_id }) => area_id === area.id) ])}
  </section>
{/each}
{#if loose.length}<section><h2>Sem área</h2>{@render rows(loose)}</section>{/if}
{#if archived.length}
  <details class="fold">
    <summary>Arquivados <span>{archived.length}</span></summary>
    {@render rows(archived)}
  </details>
{/if}
