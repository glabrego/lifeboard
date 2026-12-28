<script lang="ts">
  import type { Card } from "../lib/db"
  import { imageUrl } from "../lib/images"
  import { pictures } from "../lib/log"
  import { parseInline, plain } from "../lib/markdown"
  import Text from "./Text.svelte"

  // Without its title, a card is always open.
  let { card, untitled = false }: { card: Card, untitled?: boolean } = $props()

  const shown = $derived(pictures(card))
  const title = $derived(plain(parseInline(card.title)))
  const alt = $derived(card.kind === "photo" ? title : `Mapa: ${title}`)
</script>

{#snippet images()}
  <div class={[ "images", shown.length > 1 && "many" ]}>
    {#each shown as { image, dark } (image.position)}
      <picture>
        {#if dark}<source media="(prefers-color-scheme: dark)" srcset={imageUrl(dark.digest)}>{/if}
        <img src={imageUrl(image.digest)} width={image.width} height={image.height} {alt} loading="lazy">
      </picture>
    {/each}
  </div>
{/snippet}

{#snippet content()}
  {#if card.url}
    <a class="target" href={card.url} target="_blank" rel="noreferrer">
      {@render images()}
      <p>{card.subtitle}</p>
    </a>
  {:else}
    {@render images()}
    {#if card.subtitle}<p>{card.subtitle}</p>{/if}
  {/if}
  {#if card.note}<p class="note"><Text text={parseInline(card.note)} /></p>{/if}
{/snippet}

{#if untitled}
  <div class="card">{@render content()}</div>
{:else if card.collapsed}
  <details class="card">
    <summary><Text text={parseInline(card.title)} /></summary>
    {@render content()}
  </details>
{:else}
  <div class="card">
    <p class="title"><Text text={parseInline(card.title)} /></p>
    {@render content()}
  </div>
{/if}
