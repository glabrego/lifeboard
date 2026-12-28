<script lang="ts">
  import type { Attachment } from "../lib/db"
  import { count } from "../lib/coffee"
  import { originalUrl, proportion, size } from "../lib/files"
  import { imageUrl } from "../lib/images"
  import FileRow from "./FileRow.svelte"
  import PhotoViewer from "./PhotoViewer.svelte"
  import SaveButton from "./SaveButton.svelte"

  // What the assistant sends is offered for saving. His own photos already are on his phone.
  let { attachments, offered }: { attachments: Attachment[], offered: boolean } = $props()

  const photos = $derived(attachments.filter(({ digest }) => digest))
  const others = $derived(attachments.filter(({ digest }) => !digest))
  const originals = $derived(photos.filter(({ original }) => original))
  const bytes = $derived(originals.reduce((sum, { bytes }) => sum + bytes, 0))
  let open: number | undefined = $state()
</script>

{#if photos.length}
  <div class={[ "photos", photos.length > 1 && "several" ]} style:--proportion={proportion(photos[0]!)}>
    {#each photos as photo, i (photo.id)}
      <button aria-label={photos.length > 1 ? `Abrir foto ${i + 1} de ${photos.length}` : "Abrir foto"} onclick={() => { open = i }}>
        <img src={imageUrl(photo.digest!)} width={photo.width} height={photo.height} alt="" loading="lazy">
      </button>
    {/each}
  </div>
  {#if originals.length}
    <small>{originals.length > 1 ? `${originals.length} originais` : "original"}, {size(bytes)}</small>
    {#if offered}<p class="saving"><SaveButton attachments={originals} label={originals.length > 1 ? `Salvar ${count(originals.length, "foto", "fotos")}` : "Salvar foto"} /></p>{/if}
  {/if}
{/if}
{#each others as file (file.id)}
  {#if file.original && file.kind === "video"}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video controls preload="none" src={originalUrl(file)} aria-label={file.name}></video>
  {:else if file.original && file.kind === "audio"}
    <audio controls preload="none" src={originalUrl(file)} aria-label={file.name}></audio>
  {/if}
  <FileRow {file} />
{/each}
{#if open !== undefined}<PhotoViewer {photos} start={open} close={() => { open = undefined }} />{/if}
