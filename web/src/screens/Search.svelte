<script module lang="ts">
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { countByType, eventItems, excerpt, find, index, logItems, messageItems, taskItems, TYPES, words as wordsOf, type Piece, type Type } from "../lib/search"

  const STEP = 30
  interface Search { text: string, type: Type | "", limit: number }

  // Kept while Lifeboard is open, to come back from a result to the same place.
  const searches = new Map<string, Search>()

  const vault = $derived(lifeboard.copy?.vault ?? "")
  // Made when the search is opened, and again only when the data changes.
  const items = $derived(index([
    ...logItems(lifeboard.days, lifeboard.today),
    ...taskItems(lifeboard.tasks, lifeboard.today, vault),
    ...eventItems(lifeboard.events, lifeboard.today),
    ...messageItems(lifeboard.messages, lifeboard.channels, lifeboard.today)
  ]))
</script>

<script lang="ts">
  import { onMount } from "svelte"
  import { count } from "../lib/coffee"
  import { router } from "../lib/router.svelte"

  const kept = searches.get(router.entry)
  const search: Search = $state(kept ?? { text: "", type: "", limit: STEP })
  searches.set(router.entry, search)

  const words = $derived(wordsOf(search.text))
  const found = $derived(find(items, words))
  const counts = $derived({ "": found.length, ...countByType(found) })
  const chosen = $derived(search.type ? found.filter(({ type }) => type === search.type) : found)
  const total = $derived(countByType(items))
  // A type without anything, such as events before Google is connected, isn't offered.
  const options = $derived([ [ "", "Tudo" ], ...Object.entries(TYPES).filter(([ type ]) => total[type as Type]) ] as [ Type | "", string ][])

  // The first text is always shown, the others only when they matched.
  const shown = (texts: string[]) => texts.map((text) => excerpt(text, words))
    .filter((pieces, i) => i === 0 || pieces.some(({ match }) => match))

  let field: HTMLInputElement
  // Going back to the results doesn't cover them with the keyboard.
  onMount(() => { if (!kept) field.focus() })
</script>

{#snippet marked(pieces: Piece[])}{#each pieces as { text, match }, i (i)}{#if match}<mark>{text}</mark>{:else}{text}{/if}{/each}{/snippet}

<h1 class="visually-hidden">Busca</h1>

<form class="search" role="search" onsubmit={(event) => { event.preventDefault(); field.blur() }}>
  <input
    type="search" bind:this={field} bind:value={search.text} oninput={() => { search.limit = STEP }}
    aria-label="Buscar no log, nas tarefas, nos compromissos e nas conversas" placeholder="Log, tarefas, conversas…"
    enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
  >
  {#if search.text}
    <button type="button" aria-label="Limpar" onclick={() => { search.text = ""; field.focus() }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
    </button>
  {/if}
</form>

{#if words.length}
  <div class="filter" role="group" aria-label="Onde buscar">
    {#each options as [ type, name ] (type)}
      <button aria-pressed={search.type === type} onclick={() => { search.type = type; search.limit = STEP }}>{name} <small>{counts[type]}</small></button>
    {/each}
  </div>
  <p class="visually-hidden" role="status">{count(chosen.length, "resultado", "resultados")}</p>

  <ul class="results">
    {#each chosen.slice(0, search.limit) as { type, id, about, name, texts, href } (`${type}-${id}`)}
      <li>
        <a {href}>
          <small>{about}{#if name}{" · "}{@render marked(excerpt(name, words))}{/if}</small>
          {#each shown(texts) as pieces, i (i)}<p>{@render marked(pieces)}</p>{/each}
        </a>
      </li>
    {/each}
  </ul>
  {#if chosen.length > search.limit}
    <p class="actions"><button onclick={() => { search.limit += STEP }}>Mostrar mais {Math.min(STEP, chosen.length - search.limit)}</button></p>
  {:else if !chosen.length}
    <p class="about">
      {#if found.length}
        Nada em {TYPES[search.type as Type]} com “{search.text.trim()}”. Veja em Tudo.
      {:else}
        Nada encontrado com “{search.text.trim()}”. Tente menos palavras, ou só parte de uma.
      {/if}
    </p>
  {/if}
{:else}
  <p class="about">
    Procura em {count(total.log, "registro", "registros")} do log{lifeboard.days[0] ? `, desde ${lifeboard.days[0].date.slice(0, 4)},` : ""} e em {count(total.tasks, "tarefa", "tarefas")}{total.events ? ", além dos compromissos" : ""}{total.messages ? " e das conversas" : ""}.
    Acentos, maiúsculas e a ordem das palavras não importam.
  </p>
{/if}
