import { prefersReducedMotion } from "svelte/motion"
import { fade, slide } from "svelte/transition"

// For what enters or leaves a list, so the rest of the screen doesn't jump.
export const unfold = (node: Element) => slide(node, { duration: prefersReducedMotion.current ? 0 : 240 })
// The same, for what is beside others in a line.
export const vanish = (node: Element) => fade(node, { duration: prefersReducedMotion.current ? 0 : 160 })
