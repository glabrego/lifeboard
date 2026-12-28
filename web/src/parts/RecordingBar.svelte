<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion"
  import type { Recording } from "../lib/recording.svelte"
  import { minutes } from "../lib/voices"
  import Wave from "./Wave.svelte"

  // In the place of the field, while there is a voice that wasn't sent.
  let { voice }: { voice: Recording } = $props()

  // The newest sound is at the right.
  const latest = (most: number) => prefersReducedMotion.current ? Array(most).fill(0) : voice.levels.slice(-most).map((level) => level / voice.loudest)
</script>

<div class={[ "recording", voice.state !== "recording" && "still" ]}>
  <b></b>
  <time>{minutes(voice.seconds)}</time>
  {#if voice.state === "sending"}<span>Enviando…</span>{:else}<Wave bars={latest} />{/if}
  <span class="visually-hidden" role="status">{voice.state === "recording" ? "Gravando" : ""}</span>
</div>
