<script lang="ts">
  import { tick } from "svelte"
  import { arrived, replace } from "../lib/channels"
  import { conversationPath, NEW } from "../lib/conversations"
  import type { Channel } from "../lib/db"
  import { lifeboard } from "../lib/lifeboard.svelte"
  import type { Post } from "../lib/recording.svelte"
  import { router } from "../lib/router.svelte"
  import Conversation from "./Conversation.svelte"

  const channel: Channel = { id: NEW, name: "Nova conversa", kind: "temporary", position: 0, read_at: null, working: false, doing: null, instructions: null, main: false }

  // The first message creates the conversation, so an empty one never exists.
  const create: Post = async (message) => {
    const { id } = await lifeboard.change<{ id: number }>("POST", "/api/v1/channels", { kind: "temporary", message })
    await arrived(id)
    // He may have gone somewhere else, mainly during a voice.
    if (router.route.screen !== "new-conversation") return
    const writing = document.activeElement?.matches(".conversation textarea")
    replace(conversationPath(id))
    await tick()
    // Another field takes the place of this one, and an iPhone would close the keyboard.
    if (writing) document.querySelector<HTMLElement>(".conversation textarea")?.focus()
  }
</script>

<Conversation {channel} post={create} />
