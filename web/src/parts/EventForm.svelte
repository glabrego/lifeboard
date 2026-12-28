<script lang="ts">
  import { onMount } from "svelte"
  import { Refused } from "../lib/api"
  import { db, type CalendarEvent, type EventEdit } from "../lib/db"
  import { changesTo, contentOf, fieldsOf, rebase, startAt, type Appointment, type Fields } from "../lib/events"
  import { explainGoogle, reason } from "../lib/google"
  import { lifeboard } from "../lib/lifeboard.svelte"

  let { event, close }: { event: Appointment, close: () => void } = $props()

  interface Conditions { locked: string | null, repeats: boolean, guests: boolean }
  type Written = Pick<EventEdit, "title" | "location" | "note">

  // The form is about the event as it was when it opened, even if an update
  // arrives in the meantime.
  // svelte-ignore state_referenced_locally
  const { busy, repeats, edits, event: opened } = event
  const path = `/api/v1/events/${opened.id}`

  // In Google, changing one day is the safe choice. What he writes about his
  // work is usually true for every day.
  const dayFirst = repeats && (!busy || edits.day !== undefined)
  let onlyDay = $state(dayFirst)
  const scope = $derived(onlyDay ? "day" : "series")
  const before = $derived(edits[scope])
  const inherited = $derived(onlyDay ? edits.series : undefined)

  const text = (edit?: EventEdit) => ({ title: edit?.title ?? "", location: edit?.location ?? "", note: edit?.note ?? "" })
  let written = $state(text(edits[dayFirst ? "day" : "series"]))

  let shown = $state.raw<CalendarEvent>(opened)
  let fields = $state<Fields>(fieldsOf(opened))
  let conditions = $state<Conditions>()
  let problem = $state("")
  let working = $state(false)

  const type = $derived(shown.all_day ? "date" : "datetime-local")
  const editable = $derived(!busy && conditions !== undefined && conditions.locked === null)

  // Only Google knows if it can be changed, and how it is right now.
  async function open() {
    const answer = await lifeboard.change<Conditions>("GET", path)
    const now = await db.events.get(opened.id) ?? shown
    fields = rebase(fields, fieldsOf(shown), fieldsOf(now))
    shown = now
    conditions = answer
  }

  onMount(() => { if (!busy) attempt(open) })

  async function attempt(action: () => Promise<void>) {
    working = true
    problem = ""
    try {
      await action()
    } catch (error) {
      problem = explainGoogle(error)
      if (error instanceof Refused && error.reason === "changed") await open().catch(() => {})
    } finally {
      working = false
    }
  }

  function choose(day: boolean) {
    onlyDay = day
    written = text(edits[day ? "day" : "series"])
    if (!day) fields = { ...fields, starts: fieldsOf(shown).starts, ends: fieldsOf(shown).ends }
  }

  async function send(edit: Partial<Written>) {
    const changes = editable ? changesTo(shown, fields) : {}
    if (Object.keys(changes).length || Object.keys(edit).length) {
      await lifeboard.change("PATCH", path, { scope, changes, shown: contentOf(shown), edit })
      // The server reads the other days of the series just after answering.
      if (editable && repeats && !onlyDay) setTimeout(() => lifeboard.refresh(), 5000)
    }
    close()
  }

  function save(submit: SubmitEvent) {
    submit.preventDefault()
    const { title, location, note } = $state.snapshot(written)
    const edit = busy ? { title, location, note } : { note }
    const changed = Object.entries(edit).some(([ name, value ]) => value.trim() !== (before?.[name as keyof Written] ?? ""))
    attempt(() => send(changed ? edit : {}))
  }
</script>

<form class="fields" onsubmit={save} aria-busy={working}>
  {#if busy}
    {#if repeats}
      <label class="choice"><input type="checkbox" checked={onlyDay} onchange={({ currentTarget }) => choose(currentTarget.checked)}> Só neste dia</label>
      <p class="about">{onlyDay ? "Vale só para este dia. O que ficar vazio segue os outros dias." : "Vale para todos os dias em que este compromisso se repete."}</p>
    {/if}
    <label>Título <input type="text" bind:value={written.title} placeholder={inherited?.title ?? "Ocupado"}></label>
    <label>Lugar <input type="text" bind:value={written.location} placeholder={inherited?.location}></label>
  {:else if editable}
    {#if repeats}
      <fieldset>
        <legend>O que mudar</legend>
        <label class="choice"><input type="radio" name="scope" checked={onlyDay} onchange={() => choose(true)}> Só este dia</label>
        <label class="choice"><input type="radio" name="scope" checked={!onlyDay} onchange={() => choose(false)}> Todos os dias em que se repete</label>
      </fieldset>
    {/if}
    <label>Título <input type="text" bind:value={fields.title}></label>
    <label>Lugar <input type="text" bind:value={fields.location}></label>
    {#if repeats && !onlyDay}
      <p class="about">O horário só pode ser mudado em um dia de cada vez.</p>
    {:else}
      <label>{shown.all_day ? "Primeiro dia" : "Começo"} <input {type} required value={fields.starts} onchange={({ currentTarget }) => { fields = startAt(fields, currentTarget.value) }}></label>
      <label>{shown.all_day ? "Último dia" : "Fim"} <input {type} required min={fields.starts} bind:value={fields.ends}></label>
    {/if}
    <p class="about">Estas mudanças vão para o Google.{conditions?.guests ? " Os convidados recebem um aviso." : ""}</p>
  {:else if conditions?.locked}
    <p class="about">{reason(conditions.locked)} Você ainda pode escrever uma nota.</p>
  {:else if !problem}
    <p class="about" role="status">Consultando o Google…</p>
  {/if}

  <label>Nota <textarea rows="4" bind:value={written.note} placeholder={inherited?.note}></textarea></label>
  {#if !busy}<p class="about">A nota fica só no Lifeboard.</p>{/if}

  {#if problem}<p class="notice" role="alert">{problem}</p>{/if}
  <p class="actions">
    <button class="main" disabled={working || lifeboard.offline}>Salvar</button>
    <button type="button" onclick={close}>Cancelar</button>
    {#if busy && before}
      <button type="button" disabled={working || lifeboard.offline} onclick={() => attempt(() => send({ title: null, location: null, note: null }))}>Remover o que escrevi</button>
    {/if}
  </p>
  {#if lifeboard.offline}<p class="about">Para salvar, é preciso ter conexão.</p>{/if}
</form>
