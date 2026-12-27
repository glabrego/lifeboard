import { duration } from "./measures"
import { parseInline, plain } from "./markdown"
import type { Entry, Workout } from "./db"
import type { LogDay } from "./log"

export interface LoggedWorkout { id: number, date: string, title: string, workout: Workout, entry: Entry }

export const KINDS: Record<Workout["kind"], string> = {
  ride: "Pedal", walk: "Caminhada", run: "Corrida", swim: "Natação", other: "Outros"
}

// Every workout of the log, latest first.
export function workouts(days: LogDay[]): LoggedWorkout[] {
  return days.flatMap((day) => day.entries.flatMap((entry) =>
    entry.workout ? [ { id: entry.id, date: day.date, title: title(entry), workout: entry.workout, entry } ] : [])).reverse()
}

// The title of the route, or what the entry says he did: "[Joguei tênis de mesa](…)".
function title(entry: Entry): string {
  const route = entry.cards.find(({ kind }) => kind === "route")
  if (route?.title) return plain(parseInline(route.title))
  const link = parseInline(entry.text.split("\n")[0]!).find((part) => typeof part !== "string" && "link" in part)
  return link ? plain([ link ]) : KINDS[entry.workout!.kind]
}

// The kinds in use, most frequent first, with the mixed one at the end.
export function kinds(all: LoggedWorkout[]): Workout["kind"][] {
  const totals = Map.groupBy(all, ({ workout }) => workout.kind)
  return [ ...totals ]
    .sort(([ a, x ], [ b, y ]) => Number(a === "other") - Number(b === "other") || y.length - x.length)
    .map(([ kind ]) => kind)
}

export function byMonth(all: LoggedWorkout[]): { month: string, workouts: LoggedWorkout[] }[] {
  return [ ...Map.groupBy(all, ({ date }) => date.slice(0, 7)) ].map(([ month, workouts ]) => ({ month, workouts }))
}

const kilometres = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })

// Swimming is short enough to be told in metres.
export const distance = (metres: number) => metres < 1000 ? `${metres} m` : `${kilometres.format(metres / 1000)} km`

// The distance and time of one or more workouts, without what isn't known.
export function totals(all: Workout[]): string {
  const sum = (field: "distance_m" | "duration_s") => all.reduce((total, workout) => total + (workout[field] ?? 0), 0)
  const [ metres, seconds ] = [ sum("distance_m"), sum("duration_s") ]
  return [ metres && distance(metres), seconds && duration(seconds / 60) ].filter(Boolean).join(" · ")
}
