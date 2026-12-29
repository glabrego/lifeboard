<script lang="ts">
  import { timeOn, type Appointment } from "../lib/events"
  import { lifeboard } from "../lib/lifeboard.svelte"

  let { events, date }: { events: Appointment[], date: string } = $props()
</script>

<ul class="events">
  {#each events as event (event.id)}
    <li>
      <a href="/compromissos/{event.id}" class={{ ended: event.endsAt <= lifeboard.now }}>
        <span>{timeOn(event, date)}</span>
        <div>
          <strong>{event.title}</strong>
          <small>{[ event.location, event.calendar ].filter(Boolean).join(" · ")}</small>
        </div>
      </a>
    </li>
  {/each}
</ul>
