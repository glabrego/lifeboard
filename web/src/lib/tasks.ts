import { dayAndDate, daysBefore, weekday } from "./dates"
import type { Day, Project, Task } from "./db"
import { parseInline, plain, type Inline, type Part } from "./markdown"

// An area is its own area.
export interface ProjectTask extends Task { project: Project, area: Project }

// Every task with its project, in the order of the notes.
export function withProjects(tasks: Task[], projects: Project[]): ProjectTask[] {
  const byId = new Map(projects.map((project) => [ project.id, project ]))
  const areaOf = (project: Project) => (project.area_id !== null && byId.get(project.area_id)) || project
  return tasks.flatMap((task) => {
    const project = byId.get(task.project_id)
    return project ? [ { ...task, project, area: areaOf(project) } ] : []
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

// By area and project, in the order of the tasks. What is of the area itself goes first.
export interface Group { area: Project, count: number, projects: { project: Project, tasks: ProjectTask[] }[] }
export function byArea(tasks: ProjectTask[]): Group[] {
  return [ ...Map.groupBy(tasks, ({ area }) => area.id).values() ].map((ofArea) => {
    const { area } = ofArea[0]!
    const projects = [ ...Map.groupBy(ofArea, ({ project }) => project.id).values() ].map((tasks) => ({ project: tasks[0]!.project, tasks }))
    return { area, count: ofArea.length, projects: projects.sort((a, b) => Number(b.project.id === area.id) - Number(a.project.id === area.id)) }
  })
}

// Everything in one project, for its own page.
export function ofProject(tasks: ProjectTask[], id: number, today: string) {
  const own = tasks.filter(({ project }) => project.id === id)
  const open = own.filter(({ status }) => status === "open")
  const once = open.filter(({ recurrence }) => !recurrence)
  const dated = once.filter(({ due_on }) => due_on).sort((a, b) => a.due_on!.localeCompare(b.due_on!) || byUrgency(a, b))
  return {
    open: open.length,
    late: dated.filter(({ due_on }) => due_on! < today), today: dated.filter(({ due_on }) => due_on === today), later: dated.filter(({ due_on }) => due_on! > today),
    undated: once.filter(({ due_on }) => !due_on).sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)),
    routines: open.filter(({ recurrence }) => recurrence).sort((a, b) => (a.due_on ?? "9").localeCompare(b.due_on ?? "9")),
    done: own.filter(({ status }) => status === "done").sort((a, b) => (b.done_on ?? "").localeCompare(a.done_on ?? ""))
  }
}

// "2 para hoje, 1 atrasada e 3 rotinas"
export function summary(once: ProjectTask[], routines: ProjectTask[], today: string): string {
  const late = once.filter(({ due_on }) => due_on! < today).length
  const parts = [
    once.length > late && `${once.length - late} para hoje`, late && `${late} ${late === 1 ? "atrasada" : "atrasadas"}`,
    routines.length && `${routines.length} ${routines.length === 1 ? "rotina" : "rotinas"}`
  ].filter((part) => typeof part === "string")
  return parts.length ? parts.join(", ").replace(/, (?=[^,]*$)/, " e ") : "Nada para hoje"
}

// The days he usually chooses, without the one it already has.
export function otherDays(today: string, due_on: string | null = null): { name: string, date: string }[] {
  const days = [
    { name: "Hoje", date: today }, { name: "Amanhã", date: daysBefore(today, -1) },
    { name: "Segunda", date: daysBefore(today, -((8 - weekday(today)) % 7 || 7)) }, { name: "Daqui a uma semana", date: daysBefore(today, -7) }
  ]
  return days.filter(({ date }, i) => date !== due_on && days.findIndex((day) => day.date === date) === i)
}

const NAMES = { high: "prioridade alta", medium: "prioridade média", low: "prioridade baixa" }
export const priorityName = (task: Task) => task.priority && NAMES[task.priority]

// A routine that wasn't done is only today's. Nothing accumulates.
export function lateness(task: Task, today: string): string | null {
  if (task.recurrence || !task.due_on || task.due_on >= today) return null
  if (task.due_on === daysBefore(today, 1)) return "de ontem"
  return `desde ${task.due_on.slice(8, 10)}/${task.due_on.slice(5, 7)}`
}

// "ontem", "seg, 28/12" or, far from today, "sex, 24/12/2027".
export function dayName(date: string, today: string): string {
  if (date === today) return "hoje"
  if (date === daysBefore(today, 1)) return "ontem"
  const far = date < daysBefore(today, 180) || date > daysBefore(today, -180)
  return dayAndDate(date) + (far ? `/${date.slice(0, 4)}` : "")
}

// Tags at the end only organize the vault. In the middle they are words.
export function withoutTags(text: Inline): Inline {
  const last = text.at(-1)
  if (last === undefined) return text
  if (typeof last !== "string") return "tag" in last ? withoutTags(text.slice(0, -1)) : text
  const trimmed = last.trimEnd()
  return trimmed ? [ ...text.slice(0, -1), trimmed ] : withoutTags(text.slice(0, -1))
}

export const nameOf = (task: Task) => plain(withoutTags(parseInline(task.text)))

// The name of a task is what opens it, so its links go inside.
export function linksIn(text: Inline): Part[] {
  return text.flatMap((part): Part[] => {
    if (typeof part === "string") return []
    if ("link" in part || "note" in part) return [ part ]
    return "strong" in part ? linksIn(part.strong) : "em" in part ? linksIn(part.em) : "mark" in part ? linksIn(part.mark) : []
  })
}

export const projectPath = ({ id }: Project) => `/tarefas/projetos/${id}`
