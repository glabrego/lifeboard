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
// How long a file can go without moving, also while the server makes the small copy.
// All of it can take minutes.
const SILENCE = 90000
// Tailscale answers these when Lifeboard itself is off.
const OFF = [ 502, 503, 504 ]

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
  if (OFF.includes(response.status)) throw new Unreachable()
  const answer = await response.json().catch(() => null)
  if (!response.ok) throw new Refused(response.status, answer?.error ?? "unknown")
  return answer
}

// Sends a file as it is. fetch doesn't say how much of it was sent.
export function sendFile<T>(path: string, file: File, report: (part: number) => void, signal: AbortSignal, more: Record<string, string> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    let silence: ReturnType<typeof setTimeout>
    const moved = () => {
      clearTimeout(silence)
      silence = setTimeout(() => request.abort(), SILENCE)
    }
    request.upload.onprogress = ({ loaded, total }) => { report(loaded / total); moved() }
    request.onloadend = () => {
      clearTimeout(silence)
      const { status, response } = request
      // The status is 0 when there was no answer.
      if (!status || OFF.includes(status)) reject(new Unreachable())
      else if (status >= 400) reject(new Refused(status, response?.error ?? "unknown"))
      else resolve(response)
    }
    signal.addEventListener("abort", () => request.abort())

    request.open("PUT", path)
    request.responseType = "json"
    request.setRequestHeader("X-Lifeboard", "1")
    request.setRequestHeader("X-File-Name", encodeURIComponent(file.name))
    request.setRequestHeader("Content-Type", file.type || "application/octet-stream")
    for (const [ name, value ] of Object.entries(more)) request.setRequestHeader(name, value)
    request.send(file)
    moved()
  })
}

// What to tell the person, unless the screen has something better to say.
export function explain(error: unknown): string {
  if (error instanceof Unreachable) return "Sem conexão com o Lifeboard. Confira se a mudança foi feita quando ela voltar."
  if (error instanceof Refused && error.status === 403) return "Este aparelho não tem permissão para mudar isso."
  return "Não deu certo. Tente de novo."
}
