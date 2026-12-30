<script lang="ts">
  import { untrack } from "svelte"
  import { completion, reason } from "../lib/completion.svelte"
  import type { Project, Task } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayName, otherDays } from "../lib/tasks"
  import Dialog from "./Dialog.svelte"

  let { project, close }: { project: Project, close: () => void } = $props()

  const PRIORITIES: { priority: Task["priority"], name: string }[] = [
    { priority: "high", name: "Alta" }, { priority: "medium", name: "Média" }, { priority: null, name: "Normal" }, { priority: "low", name: "Baixa" }
  ]
  const days = $derived(otherDays(lifeboard.today).slice(0, 3))
  const active = $derived(lifeboard.projects.filter(({ archived }) => !archived))
  const areas = $derived(active.filter(({ kind, area_id }) => kind === "area" || area_id === null))

  let text = $state("")
  let place = $state(untrack(() => project.id))
  let due_on = $state<string | null>(null)
  let choosing = $state(false)
  let priority = $state<Task["priority"]>(null)
  let sending = $state(false)
  let problem = $state("")

  async function create(event: SubmitEvent) {
    event.preventDefault()
    sending = true
    problem = ""
    completion.news = ""
    try {
      await lifeboard.change("POST", `/api/v1/projects/${place}/tasks`, { text: text.trim(), priority, due_on: due_on || null })
      completion.news = `Criada: ${text.trim()}`
      close()
    } catch (error) {
      problem = reason(error)
    } finally {
      sending = false
    }
  }
</script>

<Dialog title="Nova tarefa" low locked={sending} {close}>
  <form onsubmit={create} aria-busy={sending}>
    <div class="fields">
      <input type="text" aria-label="O que fazer" placeholder="O que fazer" bind:value={text} maxlength="300" autocomplete="off" enterkeyhint="done">
      <label>Projeto
        <select bind:value={place}>
          {#each areas as area (area.id)}
            <option value={area.id}>{area.name}</option>
            {#each active.filter(({ area_id }) => area_id === area.id) as project (project.id)}<option value={project.id}>{"\u2003"}{project.name}</option>{/each}
          {/each}
        </select>
      </label>
      <div role="group" aria-labelledby="new-when">
        <p id="new-when">Quando</p>
        <div class="filter">
          {#each days as { name, date } (date)}<button type="button" aria-pressed={!choosing && due_on === date} onclick={() => { due_on = date; choosing = false }}>{name}</button>{/each}
          <button type="button" aria-pressed={choosing} onclick={() => { due_on = null; choosing = true }}>Outra data</button>
          <button type="button" aria-pressed={!choosing && !due_on} onclick={() => { due_on = null; choosing = false }}>Sem data</button>
        </div>
        {#if choosing}<input type="date" aria-label="Outra data" required min={lifeboard.today} bind:value={due_on}>{/if}
      </div>
      <div role="group" aria-labelledby="new-priority">
        <p id="new-priority">Prioridade</p>
        <div class="filter">
          {#each PRIORITIES as { priority: value, name } (name)}<button type="button" aria-pressed={priority === value} onclick={() => { priority = value }}><i class={[ "ring", value ]}></i>{name}</button>{/each}
        </div>
      </div>
    </div>
    {#if problem}<p class="problem" role="alert">{problem}</p>
    {:else if lifeboard.offline}<p>É preciso ter conexão.</p>{/if}
    <button class="main" disabled={sending || lifeboard.offline || !text.trim()}>{due_on ? `Criar para ${dayName(due_on, lifeboard.today)}` : "Criar tarefa"}</button>
  </form>
</Dialog>
