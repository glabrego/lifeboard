<script lang="ts">
  import type { Attachment } from "../lib/db"
  import { originalUrl } from "../lib/files"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import { minutes } from "../lib/voices"
  import { joined } from "../lib/wave"
  import Wave from "./Wave.svelte"

  // The address is another one for what he recorded and wasn't sent yet.
  let { file, src = originalUrl(file) }: { file: Pick<Attachment, "id" | "seconds" | "wave" | "original">, src?: string } = $props()

  let audio: HTMLAudioElement | undefined = $state()
  let playing = $state(false)
  // Until it knows what it is, the audio is at zero, wherever he pointed to.
  let ready = false
  // Where he is, in seconds. The file may not know its own length.
  let position = $state(0)
  let problem = $state("")
  const length = $derived(file.seconds ?? 1)

  $effect(() => {
    if (!playing) return
    let next = requestAnimationFrame(function follow() {
      if (ready) position = Math.min(audio!.currentTime, length)
      next = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(next)
  })

  async function toggle() {
    problem = ""
    // After a failure it still says that it is playing.
    if (audio!.error) audio!.load()
    else if (!audio!.paused) return audio!.pause()
    // A failure is told by the audio itself. Here it can also be another tap.
    await audio!.play().catch(() => {})
  }

  function go(to: number) {
    position = Math.min(Math.max(to, 0), length)
    if (ready) seek()
  }

  // Right at the end it would be over, and go back to the beginning under his finger.
  function seek() { audio!.currentTime = Math.min(position, audio!.duration - 0.05) }

  // An iPhone only moves the handle of a slider when it is dragged, and here a tap is enough.
  function point(event: PointerEvent) {
    const bar = event.currentTarget as HTMLElement
    if (event.type === "pointerdown") bar.setPointerCapture(event.pointerId)
    else if (!bar.hasPointerCapture(event.pointerId)) return
    const { left, width } = bar.getBoundingClientRect()
    go((event.clientX - left) / width * length)
  }

  function loaded() {
    ready = true
    if (position) seek()
  }

  function failed() {
    ready = false
    playing = false
    problem = lifeboard.offline ? "Sem conexão, não dá para tocar o áudio." : "Não deu para tocar o áudio. Tente de novo."
  }
</script>

{#if file.original}
  <div class="voice">
    <audio bind:this={audio} preload="none" {src} onplay={() => { playing = true }} onpause={() => { playing = false }} onended={() => { position = 0 }}
      onloadedmetadata={loaded} onerror={failed}></audio>
    <button type="button" aria-label={playing ? "Pausar áudio" : "Tocar áudio"} onclick={toggle}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={playing ? "M9 7v10M15 7v10" : "M9 6.5v11l9-5.5z"} fill={playing ? "none" : "currentColor"} /></svg></button>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class={[ "position", !file.wave && "plain-bar" ]} onpointerdown={point} onpointermove={point} style:--part={position / length}>
      {#if file.wave}<Wave bars={(most) => joined(file.wave!, most)} heard />{/if}
      <input type="range" min="0" max={length} step="1" value={position} aria-label="Posição no áudio" aria-valuetext="{minutes(position)} de {minutes(length)}" oninput={({ currentTarget }) => go(currentTarget.valueAsNumber)}>
    </div>
    <time>{minutes(position || length)}</time>
  </div>
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
{:else}
  <p class="gone">O áudio foi apagado depois de 30 dias.</p>
{/if}
