import { MediaQuery } from "svelte/reactivity"

// The bar is a column, and the conversations are beside their list. The same limit as
// in app.css.
export const wide = new MediaQuery("min-width: 744px")
// The list of days is beside the month, which then doesn't fold, and a project beside
// the tasks.
export const beside = new MediaQuery("min-width: 1000px")
