# Invented jobs in every state, for a server in development: bin/rails runner script/seed_jobs.rb
# It needs a channel, and only replaces the jobs that are there.
abort "Only in development" unless Rails.env.development?

channel = Channel.main || Channel.add("geral", "Geral")
Job.destroy_all
now = Time.current.change(usec: 0)
step = ->(name, minutes, ago = nil) { { name:, minutes:, done_at: (now - ago if ago) } }
helper = ->(name, state, text, started, *steps, **more) {
  { name:, state:, now: text, now_at: (now - 2.minutes if text), started_at: (now - started if started), after: false, steps:, shots: [], **more }
}
job = ->(key, title, started, *helpers, **more) {
  Job.report(key, channel: channel.key, title:, started_at: now - started, helpers:, **{ ended_at: nil, note: nil, problem: false }.merge(more))
}

shots = Array.new(3) { SecureRandom.hex(16) }
running = job.("horta", "Horta nova, etapa 1", 40.minutes,
  helper.("Canteiros", "working", "Medindo o segundo canteiro", 40.minutes, step.("Medir", 20, 22.minutes), step.("Cavar", 30), step.("Adubar", 15), shots:),
  helper.("Irrigação", "working", "Procurando um vazamento", 40.minutes, step.("Desenhar", 10, 31.minutes), step.("Montar", 25, 4.minutes), step.("Testar", 10)),
  helper.("Mudas", "done", "Todas plantadas", 40.minutes, step.("Escolher", 10, 28.minutes), step.("Plantar", 20, 6.minutes)),
  helper.("Dobby", "waiting", nil, nil, step.("Juntar", 15), step.("Conferir", 10), after: true),
  note: "Os canteiros demoram mais do que eu pensava.")
%w[ red-orange teal-navy khaki-olive ].zip(shots) do |colors, key|
  picture = IO.popen([ "magick", "-size", "780x1688", "gradient:#{colors}", "png:-" ], "rb", &:read)
  JobShot.find_by!(key:).take(picture)
end

job.("estufa", "Conserto da estufa", 65.minutes,
  helper.("Vidros", "stopped", "Parado: faltam dois vidros", 65.minutes, step.("Medir", 15, 45.minutes), step.("Trocar", 40)),
  helper.("Porta", "working", "Lixando a madeira", 65.minutes, step.("Lixar", 60), step.("Pintar", 45)),
  note: "Faltam dois vidros para terminar. Já procurei onde comprar.", problem: true)
job.("sementes", "Catálogo de sementes", 10.minutes,
  helper.("Dobby", "working", "Lendo os envelopes", 10.minutes, step.("Ler", 25), step.("Separar", nil)))
job.("paralelo-1a2b3c4d", "Trabalho em paralelo", 5.minutes,
  helper.("Agente 1", "working", nil, 5.minutes), helper.("Agente 2", "done", nil, 5.minutes), helper.("Agente 3", "stopped", "Parou antes de terminar", 4.minutes))
job.("vasos", "Vasos da varanda", 3.hours,
  helper.("Barro", "done", nil, 3.hours, step.("Lavar", 20, 160.minutes), step.("Secar", 60, 100.minutes)),
  helper.("Dobby", "done", nil, 100.minutes, step.("Arrumar", 15, 80.minutes), after: true), ended_at: now - 80.minutes, note: "Ficaram todos na sombra.")
job.("compostagem", "Compostagem", 26.hours,
  helper.("Caixa", "stopped", "Parou porque o Dobby reiniciou", 26.hours, step.("Montar", 30)), ended_at: now - 25.hours)

puts "Channel #{channel.id}: #{Job.order(:id).pluck(:id, :title).inspect}. Pictures at /api/v1/images/#{running.reload.helpers.first.shots.first.digest}.webp"
