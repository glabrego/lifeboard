import { prefersReducedMotion } from "svelte/motion"
import { slide } from "svelte/transition"

// For what enters or leaves a list, so the rest of the screen doesn't jump.
export const unfold = (node: Element) => slide(node, { duration: prefersReducedMotion.current ? 0 : 240 })
