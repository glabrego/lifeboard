import { SvelteSet } from "svelte/reactivity"
import type { ProjectTask } from "./tasks"

const TOGETHER = "lifeboard-late-together"
const FOLDED = "lifeboard-folded-areas"

// How he likes to see the tasks on this device.
class TasksView {
  // What is late in a list of its own, or among what is for today.
  apart = $state(localStorage.getItem(TOGETHER) === null)
  // Each list folds its areas by itself: "late-3".
  #folded = new SvelteSet<string>(JSON.parse(localStorage.getItem(FOLDED) ?? "[]"))
  // Only until Lifeboard is opened again.
  #skipped = new SvelteSet<number>()

  separate(apart: boolean) {
    this.apart = apart
    if (apart) localStorage.removeItem(TOGETHER)
    else localStorage.setItem(TOGETHER, "")
  }

  folded = (key: string) => this.#folded.has(key)

  fold(key: string) {
    if (!this.#folded.delete(key)) this.#folded.add(key)
    localStorage.setItem(FOLDED, JSON.stringify([ ...this.#folded ]))
  }

  // The most urgent one, unless he asked for another.
  next = (tasks: ProjectTask[]) => tasks.find(({ id }) => !this.#skipped.has(id)) ?? tasks[0]

  // After the last one it starts again.
  skip(task: ProjectTask, tasks: ProjectTask[]) {
    this.#skipped.add(task.id)
    if (tasks.every(({ id }) => this.#skipped.has(id))) this.#skipped.clear()
  }
}

export const tasksView = new TasksView()
