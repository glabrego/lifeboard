<script lang="ts">
  import { fullName } from "./lib/coffee"
  import { backupIsLate } from "./lib/backup"
  import { dateTime, heading } from "./lib/dates"
  import { lifeboard } from "./lib/lifeboard.svelte"
  import { pauseOthers } from "./lib/playing"
  import { router } from "./lib/router.svelte"
  import DayLog from "./parts/DayLog.svelte"
  import Coffee from "./screens/Coffee.svelte"
  import Coffees from "./screens/Coffees.svelte"
  import Conversation from "./screens/Conversation.svelte"
  import Conversations from "./screens/Conversations.svelte"
  import Device from "./screens/Device.svelte"
  import Event from "./screens/Event.svelte"
  import Home from "./screens/Home.svelte"
  import Search from "./screens/Search.svelte"
  import Tasks from "./screens/Tasks.svelte"
  import Workout from "./screens/Workout.svelte"
  import Workouts from "./screens/Workouts.svelte"

  const tabs = [
    { path: "/", name: "Início", icon: "M4 11 12 4l8 7v9h-5v-6H9v6H4z" },
    { path: "/tarefas", name: "Tarefas", icon: "M4 6l1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M11.5 6.5H20M11.5 13H20M11.5 19.5H20" },
    { path: "/cafes", name: "Cafés", icon: "M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3" },
    { path: "/treinos", name: "Treinos", icon: "M7 6v12M17 6v12M4 9v6M20 9v6M7 12h10" },
    { path: "/conversas", name: "Conversas", icon: "M4 5h16v11H10l-4 4v-4H4z" }
  ]

  const route = $derived(router.route)

  // The tab stays marked on the screens inside it.
  function current(path: string) {
    if (router.path === path) return "page"
    if (path === "/" && route.screen === "day") return "true"
    if (path === "/tarefas" && route.screen === "event") return "true"
    return path !== "/" && router.path.startsWith(`${path}/`) ? "true" : undefined
  }

  const coffee = $derived(route.screen === "coffee" ? lifeboard.coffeesById.get(route.id) : undefined)
  const workout = $derived(route.screen === "workout" ? lifeboard.workouts.find(({ id }) => id === route.id) : undefined)
  const event = $derived(route.screen === "event" ? lifeboard.events.find(({ id }) => id === route.id) : undefined)
  const channel = $derived(route.screen === "conversation" ? lifeboard.channels.find(({ id }) => id === route.id) : undefined)
  const title = $derived.by(() => {
    if (coffee) return fullName(coffee)
    if (workout) return workout.title
    if (event) return event.title
    if (channel) return channel.name
    if (route.screen === "day") return heading(route.date, lifeboard.today)
    return { coffees: "Cafés", workouts: "Treinos", tasks: "Tarefas", search: "Busca", device: "Aparelho", conversations: "Conversas", conversation: "", home: "", coffee: "", workout: "", event: "", missing: "" }[route.screen]
  })
  const age = $derived(lifeboard.copy?.readAt ? `Dados de ${dateTime(lifeboard.copy.readAt)}` : "")
</script>

<svelte:head><title>{title ? `${title} · Lifeboard` : "Lifeboard"}</title></svelte:head>

<svelte:document onplaycapture={({ target }) => pauseOthers(target)} />

<main>
  {#if lifeboard.copy && !lifeboard.left && route.screen !== "search" && !channel}
    <a class="to-search" href="/aparelho" aria-label="Aparelho" aria-current={route.screen === "device" ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" /></svg></a>
    <a class="to-search" href="/busca" aria-label="Buscar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20" /></svg></a>
  {/if}
  {#if lifeboard.offline && lifeboard.copy}
    <p class="notice" role="status">Sem conexão com o Lifeboard. {age}.</p>
  {:else if lifeboard.copy?.failing}
    <p class="notice" role="status">O Lifeboard não conseguiu ler o vault. {age}.</p>
  {:else if lifeboard.copy && backupIsLate(lifeboard.copy)}
    <p class="notice" role="status">O backup do Lifeboard não está funcionando. Veja em <a href="/aparelho">Aparelho</a>.</p>
  {/if}

  {#if route.screen === "device"}
    <Device />
  {:else if lifeboard.left}
    <h1>Lifeboard</h1>
    <p>Você apagou os dados deste aparelho.</p>
    <p class="actions"><button onclick={() => lifeboard.comeBack()}>Baixar de novo</button></p>
  {:else if !lifeboard.copy}
    <h1>Lifeboard</h1>
    {#if lifeboard.offline}
      <p>Sem conexão com o Lifeboard, e este aparelho ainda não tem uma cópia. Confira a internet e o Tailscale.</p>
      <p class="actions"><button onclick={() => lifeboard.refresh()}>Tentar de novo</button></p>
    {:else}
      <p role="status">Baixando seus dados…</p>
    {/if}
  {:else if route.screen === "home"}
    <Home />
  {:else if route.screen === "day"}
    {#key route.date}<DayLog date={route.date} />{/key}
  {:else if route.screen === "search"}
    <Search />
  {:else if route.screen === "tasks"}
    <Tasks />
  {:else if route.screen === "coffees"}
    <Coffees />
  {:else if coffee}
    {#key coffee.id}<Coffee {coffee} />{/key}
  {:else if route.screen === "workouts"}
    <Workouts />
  {:else if workout}
    {#key workout.id}<Workout logged={workout} />{/key}
  {:else if route.screen === "conversations"}
    <Conversations />
  {:else if channel}
    {#key channel.id}<Conversation {channel} />{/key}
  {:else if event}
    {#key event.id}<Event {event} />{/key}
  {:else}
    <h1>Não encontrei esta página</h1>
    <p><a href="/">Ir para o início</a></p>
  {/if}

  {#if age && !channel}<footer>{age}{lifeboard.copy?.complete ? "" : ", cópia incompleta"}</footer>{/if}
</main>

<nav aria-label="Principal">
  {#each tabs as { path, name, icon } (path)}
    <a href={path} aria-current={current(path)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{name}
    </a>
  {/each}
</nav>
