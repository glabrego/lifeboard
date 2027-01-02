require "test_helper"
require_relative "../support/push_helper"
require_relative "../support/file_helper"

# When the app is told, and as what. See docs/decisions/0041-notifications-of-the-app.md
class AppNotificationsTest < ActionDispatch::IntegrationTest
  include PushHelper
  include FileHelper
  include ActiveJob::TestHelper

  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    apple_key
    install "iphone"
  end

  test "what arrives by itself is news, and an answer to him isn't" do
    write "Resumo do dia"
    assert_equal [ [ "news", "Resumo do dia" ] ], told
    say "Anota isso"
    write "Anotado"
    assert_equal [ [ "answer", "Anotado" ] ], told
    write "Resumo da noite"
    assert_equal [ [ "news", "Resumo da noite" ] ], told
  end

  test "progress is never told, and the end of a turn is" do
    say "Procura isso"
    working true
    write "Vou procurar"
    assert_empty told
    write "Achei"
    working false
    assert_equal [ [ "answer", "Achei" ] ], told
  end

  test "news follows its channel, and the answer doesn't" do
    { "silent" => [ [ "news", "Resumo", nil ] ], "none" => [] }.each do |alert, expected|
      choose alert
      write "Resumo"
      assert_equal expected, told(:sound), alert
      say "Anota isso"
      write "Anotado"
      assert_equal [ [ "answer", "Anotado", "default" ] ], told(:sound), alert
    end
    write "Resumo"
    assert_empty told
    choose "sound"
    working true
    working false
    assert_empty told, "What wasn't told came up later"
  end

  # What he had said still waits for the end of the turn, whatever was told or seen meanwhile.
  test "the end of a turn is an answer after a question, a reminder, or its first words on his screen" do
    choose "none"
    say "Publica"
    working true
    ask "Posso publicar?"
    assert_equal [ [ "asking", "Posso publicar?" ] ], told
    Question.sole.then { |question| question.answer(question.options.first) }
    write "Publicado"
    working false
    assert_equal [ [ "answer", "Publicado" ] ], told

    say "Procura isso"
    working true
    read write("Vou procurar")
    write "Regar a horta", reminder: true
    assert_equal [ [ "reminder", "Regar a horta" ] ], told
    write "Achei"
    working false
    assert_equal [ [ "answer", "Achei" ] ], told
    write "Resumo"
    assert_empty told
  end

  test "an answer that he saw to the end was given" do
    say "Anota isso"
    working true
    read write("Anotado")
    working false
    assert_empty told
    write "Resumo"
    assert_equal [ [ "news", "Resumo" ] ], told
  end

  test "what he says after a message doesn't make it an answer" do
    write "Resumo"
    say "Obrigado"
    assert_equal [ [ "news", "Resumo" ] ], told
    write "De nada"
    assert_equal [ [ "answer", "De nada" ] ], told
  end

  test "a reminder doesn't wait for the end of the turn, or take the place of the answer" do
    choose "none"
    say "Procura isso"
    working true
    write "Achei"
    write "Regar a horta", reminder: true
    assert_equal [ [ "reminder", "Regar a horta" ] ], told
    working false
    assert_equal [ [ "answer", "Achei" ] ], told
  end

  test "each reminder is told once, when it is written" do
    write "Regar a horta", reminder: true
    write "Tirar o lixo", reminder: true
    write "Resumo"
    assert_equal [ [ "reminder", "Regar a horta" ], [ "reminder", "Tirar o lixo" ], [ "news", "Resumo" ] ], told

    id = write("Reg", reminder: true, writing: true)
    edit id, "Regar", writing: true
    assert_empty told
    edit id, "Regar a estufa"
    assert_equal [ [ "reminder", "Regar a estufa" ] ], told
    edit id, "Regar a estufa hoje"
    working true
    working false
    assert_empty told
  end

  test "a reminder that he saw isn't told" do
    travel_to Time.current.change(usec: 0)
    id = write("Regar a horta", reminder: true)
    travel 1.second
    read id
    assert_empty told
  end

  test "a reminder that is only a photo isn't part of what came before" do
    send_photo = ->(**more) { write "", attachments: [ upload(photo(40, 30), path: "/api/v1/assistant/attachments", headers: @token) ], **more }
    send_photo.call
    send_photo.call reminder: true
    assert_equal [ [ "news", "Foto" ], [ "reminder", "Foto" ] ], told
    # Nor does one that comes after it tell it again.
    send_photo.call
    assert_empty told
  end

  test "waiting for him is asking, with buttons or without, and permission is its own kind" do
    working true
    ask "Posso?"
    assert_equal [ [ "asking", "Posso?" ] ], told
    write "Quais?", waiting: true, reminder: true
    assert_equal [ [ "asking", "Quais?" ] ], told
    ask "Posso rodar isto?", permission: true, reminder: true
    assert_equal [ [ "permission", "Posso rodar isto?" ] ], told
    write "Responda por escrito", permission: true
    assert_equal [ [ "permission", "Responda por escrito" ] ], told
  end

  test "suggestions are news or an answer, and can be in a reminder" do
    choose "none"
    suggest
    assert_empty told
    say "O que falta?"
    suggest
    assert_equal [ [ "answer", "Conta de água" ] ], told
    suggest reminder: true
    assert_equal [ [ "reminder", "Conta de água" ] ], told
  end

  test "a temporary conversation always has an answer, and says that it is one" do
    post "/api/v1/channels", params: { kind: "temporary", message: { text: "Como podar?", key: "a" } }, headers: OWNER, as: :json
    key = Channel.last.key
    write "No inverno", channel: key
    assert_equal [ [ "answer", "No inverno" ] ], told
    write "E com a lua certa", channel: key
    tell
    assert_equal [ true, "answer" ], @push.apps.sole.values_at("temporary", "kind")
  end

  test "the web gets the same, except that it has no silent one" do
    AppDevice.delete_all
    subscribe "mac"
    web = -> { tell && @push.received.map { |notification| notification["body"] }.tap { @push.received.clear } }
    choose "silent"
    write "Resumo"
    assert_equal [ "Resumo" ], web.call
    choose "none"
    write "Resumo"
    assert_empty web.call
    say "Anota isso"
    write "Anotado"
    assert_equal [ "Anotado" ], web.call
  end

  test "without the key of Apple the web is still told, and nothing waits to be sent" do
    AppleKey.delete_all
    subscribe "mac"
    write "Resumo"
    perform_enqueued_jobs only: NotifyJob
    assert_enqueued_jobs 1, only: SendNotificationJob
    tell
    assert_equal [ 1, 0 ], [ @push.received.size, @push.apps.size ]
  end

  test "a failure is tried again a few times, and the log has nothing of it" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    ActiveJob::Base.logger.broadcast_to(logger) unless ActiveJob::Base.logger.equal?(Rails.logger)
    @push.status, @push.reason = 503, "ServiceUnavailable"
    write "Segredo dele"
    tell
    assert_equal 4, @push.requests.size
    assert_includes log.string, "Notification not sent: Apple answered 503 ServiceUnavailable"
    [ *@push.install("iphone").values_at(:token, :secret), "Segredo", "MADEUPKEY1", "MADEUPTEAM", "bearer" ].each { |value| assert_not log.string.include?(value), "The log has #{value}" }
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def write(text, channel: "notas", **more)
      post "/api/v1/assistant/messages", params: { channel:, text:, **more }, headers: @token, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def ask(text, **more) = write(text, question: { key: "clarify:#{SecureRandom.hex(4)}", options: [ { label: "Pode", value: "0" } ] }, **more)

    def suggest(**more)
      write "", questions: [ { key: "action:#{SecureRandom.hex(4)}", text: "Conta de água", options: [ { label: "Criar tarefa", value: "a" } ] } ], **more
    end

    def edit(id, text, writing: false)
      patch "/api/v1/assistant/messages/#{id}", params: { text:, writing: }, headers: @token, as: :json
      assert_response :no_content
    end

    def working(working) = patch("/api/v1/assistant/channels/notas", params: { working: }, headers: @token, as: :json)
    def choose(alert) = patch("/api/v1/channels/#{@channel.id}", params: { alert: }, headers: OWNER, as: :json)
    def read(message_id) = put("/api/v1/channels/#{@channel.id}/reading", params: { message_id: }, headers: OWNER, as: :json)
    def say(text) = post("/api/v1/channels/#{@channel.id}/messages", params: { text:, key: SecureRandom.hex }, headers: OWNER, as: :json)

    # As if a few seconds went by.
    def tell
      perform_enqueued_jobs while enqueued_jobs.any?
      true
    end

    # The notifications since the last time.
    def told(*more)
      tell
      @push.apps.map { |app| [ app["kind"], app["text"], *more.map { |name| app["aps"][name.to_s] } ] }.tap { @push.apps.clear }
    end
end
