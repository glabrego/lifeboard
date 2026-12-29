import { explain, Refused } from "./api"

export interface GoogleSettings {
  client_id: boolean
  client_secret: boolean
  connected: boolean
  redirect_uri: string
  read_at: string | null
  problem: string | null
  reading: boolean
  calendars: { id: number, name: string, kind: "details" | "busy", followed: boolean, counts: boolean }[]
}

// The codes of Google::Error, in words.
const REASONS: Record<string, string> = {
  // Authorizing.
  refused: "Você não autorizou o acesso. Nada mudou.",
  expired: "O pedido de autorização venceu ou já foi usado. Tente de novo.",
  missing_scopes: "Faltou uma permissão. Autorize de novo e marque as duas: ver a lista de agendas e editar eventos.",
  no_refresh_token: "O Google não deu acesso permanente. Autorize de novo.",
  missing_client: "Preencha o ID e a chave secreta do cliente.",
  wrong_client: "O Google não reconheceu o cliente. Confira o ID e a chave secreta.",
  // Reading.
  revoked: "O Google não aceita mais a autorização. Autorize de novo na aba Aparelho.",
  api_disabled: "A Google Calendar API não está ativada no projeto do Google Cloud.",
  empty: "O Google respondeu que não há nada. Mantive o que já estava aqui.",
  not_found: "O Google não encontrou uma das agendas. Se ela não existe mais, deixe de acompanhá-la.",
  rate_limited: "O Google pediu para esperar. Tente de novo em alguns minutos.",
  unreachable: "O Google não respondeu. Tente de novo.",
  failed: "O Google respondeu algo inesperado. Tente de novo.",
  // Changing an event.
  changed: "Este compromisso mudou no Google enquanto você editava. O que você não tinha mexido já está atualizado. Confira e salve de novo.",
  deleted: "Este compromisso foi apagado no Google.",
  invalid_times: "O fim precisa ser depois do começo.",
  not_allowed: "O Google não permitiu essa mudança.",
  read_only: "Esta agenda é só para leitura.",
  from_gmail: "O Google criou este compromisso a partir de um e-mail e não deixa mudá-lo.",
  special: "Este tipo de compromisso só pode ser mudado no próprio Google Agenda.",
  other_organizer: "Outra pessoa organiza este compromisso, e só ela pode mudá-lo."
}

export const reason = (code: string) => REASONS[code] ?? REASONS.failed!

export const explainGoogle = (error: unknown) =>
  error instanceof Refused && error.reason in REASONS ? reason(error.reason) : explain(error)
