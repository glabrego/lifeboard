import { Unreachable } from "./api"
import { draftOf } from "./draft.svelte"
import { lifeboard } from "./lifeboard.svelte"
import { router } from "./router.svelte"

// Waits until a channel that was just created is on the screens, or going to it would
// find nothing. If it doesn't come, trying again with the same key is harmless.
export async function arrived(id: number): Promise<void> {
  for (let tries = 0; !lifeboard.channels.some((channel) => channel.id === id); tries += 1) {
    if (lifeboard.offline || tries === 400) throw new Unreachable()
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

// Another screen in the place of this one, so that going back doesn't return to it.
export function replace(path: string) {
  history.replaceState(history.state, "", path)
  router.path = path
}

// What he was writing in a channel that was deleted.
export function dropDraft(id: number) {
  const draft = draftOf(id)
  draft.voice.discard()
  for (const upload of draft.files.list) draft.files.remove(upload)
  draft.text = ""
  draft.keep()
}
