<script lang="ts">
  import { untrack } from "svelte"
  import { Refused } from "../lib/api"
  import { completion, reason } from "../lib/completion.svelte"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { dayName, nameOf, otherDays, type ProjectTask } from "../lib/tasks"
  import Dialog from "./Dialog.svelte"

  let { task, close }: { task: ProjectTask, close: () => void } = $props()

  // As it was when he asked, even if it changes in the meantime.
  const { id, due_on } = untrack(() => task)
  const name = untrack(() => nameOf(task))
  const today = $derived(lifeboard.today)
  let chosen = $state("")
  let sending = $state(false)
  let problem = $state("")

  async function postpone(date: string) {
    sending = true
    problem = ""
    completion.news = ""
    completion.problems.delete(id)
    try {
      await lifeboard.change("PATCH", `/api/v1/tasks/${id}`, { due_on: date })
      completion.news = `Para ${dayName(date, today)}: ${name}`
      close()
    } catch (error) {
      if (!(error instanceof Refused)) {
        problem = reason(error)
        return
      }
      // The server has just read the note again. The task can go to another list, and
      // this would close with the reason in it.
      completion.problems.set(id, { name, message: reason(error) })
      close()
      lifeboard.refresh()
    } finally {
      sending = false
    }
  }
</script>

<Dialog title={due_on ? "Adiar" : "Escolher o dia"} low locked={sending} {close}>
  <p>{name}</p>
  <ul class="when">
    {#each otherDays(today, due_on) as { name, date } (date)}
      <li><button disabled={sending || lifeboard.offline} onclick={() => postpone(date)}>{name} <span>{dayName(date, today) === "hoje" ? "" : dayName(date, today)}</span></button></li>
    {/each}
    <!-- An iPhone reports each day he touches while choosing, so it needs the button. -->
    <li><label>Outra data <input type="date" min={today} disabled={sending || lifeboard.offline} bind:value={chosen}></label></li>
  </ul>
  {#if problem}<p class="problem" role="alert">{problem}</p>
  {:else if lifeboard.offline}<p>É preciso ter conexão.</p>{/if}
  {#if chosen && chosen >= today}<button class="main" disabled={sending || lifeboard.offline} onclick={() => postpone(chosen)}>{due_on ? "Adiar" : "Marcar"} para {dayName(chosen, today)}</button>{/if}
</Dialog>
