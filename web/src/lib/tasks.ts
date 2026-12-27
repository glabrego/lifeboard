import { daysBefore, weekday } from "./dates"
import type { Day, Project, Task } from "./db"
import type { Inline } from "./markdown"

export interface ProjectTask extends Task { project: Project }

// Every task with its project, in the order of the notes.
export function withProjects(tasks: Task[], projects: Project[]): ProjectTask[] {
  const byId = new Map(projects.map((project) => [ project.id, project ]))
  return tasks.flatMap((task) => {
    const project = byId.get(task.project_id)
    return project ? [ { ...task, project } ] : []
  }).sort((a, b) => a.project.name.localeCompare(b.project.name, "pt-BR") || a.position - b.position)
}

// The daily note knows about holidays. Weekends don't depend on it.
export const isDayOff = (date: string, day?: Day) => day?.day_off || [ 0, 6 ].includes(weekday(date))

const PRIORITIES = [ "high", "medium", null, "low" ]
const byUrgency = (a: Task, b: Task) =>
  PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.due_on!.localeCompare(b.due_on!)

const isOpen = (task: ProjectTask) => task.status === "open" && task.due_on !== null && !task.project.archived

// What is due today or late. On days off, tasks of work are only counted.
export function openTasks(tasks: ProjectTask[], today: string, dayOff: boolean) {
  const due = tasks.filter((task) => isOpen(task) && task.due_on! <= today)
  const shown = due.filter((task) => !dayOff || !task.project.work).sort(byUrgency)
  return {
    once: shown.filter((task) => !task.recurrence), routines: shown.filter((task) => task.recurrence),
    total: shown.length, hidden: due.length - shown.length
  }
}

export const doneOn = (tasks: ProjectTask[], date: string) =>
  tasks.filter((task) => task.status === "done" && task.done_on === date)

// The days after today. What is done every day would only repeat itself.
export function upcoming(tasks: ProjectTask[], today: string, days: number): ProjectTask[] {
  const last = daysBefore(today, -days)
  return tasks
    .filter((task) => isOpen(task) && task.due_on! > today && task.due_on! <= last && !task.recurrence?.startsWith("every day"))
    .sort((a, b) => a.due_on!.localeCompare(b.due_on!) || byUrgency(a, b))
}

const NAMES = { high: "prioridade alta", medium: "prioridade média", low: "prioridade baixa" }
export const priorityName = (task: Task) => task.priority && NAMES[task.priority]

// A routine that wasn't done is only today's. Nothing accumulates.
export function lateness(task: Task, today: string): string | null {
  if (task.recurrence || !task.due_on || task.due_on >= today) return null
  if (task.due_on === daysBefore(today, 1)) return "de ontem"
  return `desde ${task.due_on.slice(8, 10)}/${task.due_on.slice(5, 7)}`
}

// Tags at the end only organize the vault. In the middle they are words.
export function withoutTags(text: Inline): Inline {
  const last = text.at(-1)
  if (last === undefined) return text
  if (typeof last !== "string") return "tag" in last ? withoutTags(text.slice(0, -1)) : text
  const trimmed = last.trimEnd()
  return trimmed ? [ ...text.slice(0, -1), trimmed ] : withoutTags(text.slice(0, -1))
}
