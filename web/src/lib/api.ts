// Changes sent to the server. Nothing is kept to be sent later: without a
// connection the change just doesn't happen. See docs/decisions/0017.

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"

// The server couldn't be reached, so it isn't known if the change was made.
export class Unreachable extends Error {}

// The server answered no. The reason is a code, such as "changed_in_vault".
export class Refused extends Error {
  constructor(readonly status: number, readonly reason: string) { super(`${status}: ${reason}`) }
}

const TIMEOUT = 20000

export async function send<T = unknown>(method: Method, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT),
      headers: { "X-Lifeboard": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
  } catch {
    throw new Unreachable()
  }
  // Tailscale answers these when Lifeboard itself is off.
  if ([ 502, 503, 504 ].includes(response.status)) throw new Unreachable()
  const answer = await response.json().catch(() => null)
  if (!response.ok) throw new Refused(response.status, answer?.error ?? "unknown")
  return answer
}

// What to tell the person, unless the screen has something better to say.
export function explain(error: unknown): string {
  if (error instanceof Unreachable) return "Sem conexão com o Lifeboard. Confira se a mudança foi feita quando ela voltar."
  if (error instanceof Refused && error.status === 403) return "Este aparelho não tem permissão para mudar isso."
  return "Não deu certo. Tente de novo."
}
