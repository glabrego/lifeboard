<script lang="ts">
  import { doing } from "../lib/doing.svelte"

  let { channel }: { channel: number } = $props()

  $effect(() => doing.show(channel))
</script>

<!-- The phrases change all the time, so a screen reader gets words that don't. -->
<span class="visually-hidden">Dobby está trabalhando</span><span aria-hidden="true">{doing.phrase(channel)}</span>
