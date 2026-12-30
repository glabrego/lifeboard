<script lang="ts">
  import { fullName } from "./lib/coffee"
  import { backupIsLate } from "./lib/backup"
  import { calendar } from "./lib/calendar-view"
  import { capture } from "./lib/capture.svelte"
  import { dateTime, heading } from "./lib/dates"
  import { lifeboard } from "./lib/lifeboard.svelte"
  import { pauseOthers } from "./lib/playing"
  import { router } from "./lib/router.svelte"
  import { beside as columns, wide } from "./lib/wide"
  import Capture from "./parts/Capture.svelte"
  import DayLog from "./parts/DayLog.svelte"
  import Gone from "./parts/Gone.svelte"
  import Calendar from "./screens/Calendar.svelte"
  import Coffee from "./screens/Coffee.svelte"
  import Coffees from "./screens/Coffees.svelte"
  import Conversation from "./screens/Conversation.svelte"
  import Conversations from "./screens/Conversations.svelte"
  import Device from "./screens/Device.svelte"
  import Event from "./screens/Event.svelte"
  import Home from "./screens/Home.svelte"
  import NewConversation from "./screens/NewConversation.svelte"
  import Project from "./screens/Project.svelte"
  import Projects from "./screens/Projects.svelte"
  import Search from "./screens/Search.svelte"
  import Tasks from "./screens/Tasks.svelte"
  import Workout from "./screens/Workout.svelte"
  import Workouts from "./screens/Workouts.svelte"

  const tabs = [
    { path: "/", name: "Início", icon: "M4 11 12 4l8 7v9h-5v-6H9v6H4z" },
    { path: "/tarefas", name: "Tarefas", icon: "M4 6l1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M11.5 6.5H20M11.5 13H20M11.5 19.5H20" },
    { path: "/calendario", name: "Calendário", icon: "M4 6h16v14H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4" },
    { path: "/conversas", name: "Conversas", icon: "M4 5h16v11H10l-4 4v-4H4z" }
  ]

  const route = $derived(router.route)

  // The tab stays marked on the screens inside it.
  function current(path: string) {
    if (router.path === path) return "page"
    if (path === "/" && [ "day", "coffees", "coffee", "workouts", "workout" ].includes(route.screen)) return "true"
    if (path === "/calendario" && route.screen === "event") return "true"
    return path !== "/" && router.path.startsWith(`${path}/`) ? "true" : undefined
  }

  const coffee = $derived(route.screen === "coffee" ? lifeboard.coffeesById.get(route.id) : undefined)
  const workout = $derived(route.screen === "workout" ? lifeboard.workouts.find(({ id }) => id === route.id) : undefined)
  const event = $derived(route.screen === "event" ? lifeboard.events.find(({ id }) => id === route.id) : undefined)
  const channel = $derived(route.screen === "conversation" ? lifeboard.channels.find(({ id }) => id === route.id) : undefined)
  const project = $derived(route.screen === "project" ? lifeboard.projects.find(({ id }) => id === route.id) : undefined)
  const title = $derived.by(() => {
    if (coffee) return fullName(coffee)
    if (workout) return workout.title
    if (event) return event.title
    if (channel) return channel.name
    if (project) return project.name
    if (route.screen === "day") return heading(route.date, lifeboard.today)
    return { coffees: "Cafés", workouts: "Treinos", tasks: "Tarefas", projects: "Projetos", project: "", calendar: "Calendário", search: "Busca", device: "Aparelho", conversations: "Conversas", "new-conversation": "Nova conversa", conversation: "", home: "", coffee: "", workout: "", event: "", missing: "" }[route.screen]
  })
  const talking = $derived(lifeboard.copy && !lifeboard.left && [ "conversations", "conversation", "new-conversation" ].includes(route.screen))
  // The list on the left, and the open conversation on the right.
  const beside = $derived(wide.current && talking)
  // A conversation takes the whole phone, and what is behind it can't be reached.
  const alone = $derived(beside || channel || route.screen === "new-conversation")
  // The calendar puts them in its own places.
  const dated = $derived(route.screen === "calendar" && lifeboard.copy && !lifeboard.left)
  // Coming back from an event finds the same day, and coming from anywhere else, today.
  $effect.pre(() => { if (route.screen !== "calendar" && route.screen !== "event") calendar.reset() })
  const age = $derived(lifeboard.copy?.readAt ? `Dados de ${dateTime(lifeboard.copy.readAt)}` : "")
</script>

<svelte:head><title>{title ? `${title} · Lifeboard` : "Lifeboard"}</title></svelte:head>

<svelte:document onplaycapture={({ target }) => pauseOthers(target)} />

{#snippet links()}
  {#if lifeboard.copy && !lifeboard.left && route.screen !== "search"}
    <a class="to-search" href="/aparelho" aria-label="Aparelho" aria-current={route.screen === "device" ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" /></svg></a>
    <a class="to-search" href="/busca" aria-label="Buscar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20" /></svg></a>
  {/if}
{/snippet}

{#snippet opened()}
  {#key router.path}<div class="second open">{#if project}<Project {project} />{:else}<Projects />{/if}</div>{/key}
{/snippet}

{#snippet notices()}
  {#if lifeboard.offline && lifeboard.copy}
    <p class="notice" role="status">Sem conexão com o Lifeboard. {age}.</p>
  {:else if lifeboard.copy?.failing}
    <p class="notice" role="status">O Lifeboard não conseguiu ler o vault. {age}.</p>
  {:else if lifeboard.copy && backupIsLate(lifeboard.copy)}
    <p class="notice" role="status">O backup do Lifeboard não está funcionando. Veja em <a href="/aparelho">Aparelho</a>.</p>
  {/if}
{/snippet}

{#snippet top()}
  {@render links()}
  {@render notices()}
{/snippet}

{#snippet bottom()}
  {#if age}<footer>{age}{lifeboard.copy?.complete ? "" : ", cópia incompleta"}</footer>{/if}
{/snippet}

<main class={{ beside }}>
  {#if !alone && !dated}{@render top()}{/if}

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
  {:else if talking}
    <!-- Two blocks, so that turning a tablet never makes again what stays on the screen. -->
    {#if beside || route.screen === "conversations"}
      <div class={{ side: beside }}>
        {#if beside}{@render top()}{/if}
        <Conversations />
        {#if beside}{@render bottom()}{/if}
      </div>
    {/if}
    {#if channel}
      {#key channel.id}<Conversation {channel} />{/key}
    {:else if route.screen === "new-conversation"}
      <NewConversation />
    {:else if route.screen === "conversation"}
      {#key route.id}<Gone />{/key}
    {:else if beside}
      <p class="empty">Escolha um canal ou uma conversa</p>
    {/if}
  {:else if route.screen === "home"}
    <Home />
  {:else if route.screen === "day"}
    {#key route.date}<DayLog date={route.date} />{/key}
  {:else if route.screen === "search"}
    <Search />
  {:else if route.screen === "tasks" || (columns.current && (project || route.screen === "projects"))}
    <Tasks project={route.screen === "tasks" ? undefined : opened} />
  {:else if route.screen === "projects"}
    <Projects />
  {:else if project}
    {#key project.id}<Project {project} />{/key}
  {:else if route.screen === "calendar"}
    <Calendar {links} {notices} {bottom} />
  {:else if route.screen === "coffees"}
    <Coffees />
  {:else if coffee}
    {#key coffee.id}<Coffee {coffee} />{/key}
  {:else if route.screen === "workouts"}
    <Workouts />
  {:else if workout}
    {#key workout.id}<Workout logged={workout} />{/key}
  {:else if event}
    {#key event.id}<Event {event} />{/key}
  {:else}
    <h1>Não encontrei esta página</h1>
    <p><a href="/">Ir para o início</a></p>
  {/if}

  {#if !alone && !dated}{@render bottom()}{/if}
</main>

<nav aria-label="Principal">
  {#each tabs as { path, name, icon } (path)}
    <a href={path} aria-current={current(path)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{name}
    </a>
  {/each}
  <button aria-haspopup="dialog" onclick={() => capture.open()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Capturar</button>
</nav>

<Capture />
