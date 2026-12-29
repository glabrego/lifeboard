require "test_helper"
require_relative "../support/file_helper"
require_relative "../support/push_helper"

# What the assistant is told about each conversation, and what happens to what it still
# does in one that was deleted.
class DeletedChannelsTest < ActionDispatch::IntegrationTest
  include FileHelper
  include PushHelper
  include ActiveJob::TestHelper

  setup do
    @main = Channel.add("geral", "Geral")
    @recipes = Channel.add("receitas", "Receitas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    subscribe "iphone"
  end

  # The beginning of what he said is only its name until the assistant knows the subject.
  test "a temporary conversation gets the subject as its name" do
    post "/api/v1/channels", params: { kind: "temporary", message: { text: "Qual a diferença entre AAC e MP3?", key: "nova" } }, headers: OWNER, as: :json
    id = response.parsed_body["id"]
    channel = Channel.find(id)
    assert_equal [ true ], inbox["messages"].pluck("untitled")
    entitle(channel.key, "  ")
    assert_equal "Qual a diferença entre AAC e MP3?", channel.reload.name
    before = Change.maximum(:id)
    entitle(channel.key, "Diferença entre **AAC** e MP3")
    assert_equal "Diferença entre AAC e MP3", channels.last["name"]
    assert_operator Change.maximum(:id), :>, before

    # Only once, and never over a name that he gave.
    assert_equal [ false ], inbox["messages"].pluck("untitled")
    entitle(channel.key, "Outro assunto")
    assert_equal "Diferença entre AAC e MP3", channel.reload.name
    entitle(channel.key, "a" * 100)
    post "/api/v1/channels", params: { kind: "temporary", message: { text: "Oi", key: "outra" } }, headers: OWNER, as: :json
    other = Channel.find(response.parsed_body["id"])
    other.update!(name: "Do meu jeito")
    entitle(other.key, "Saudação")
    assert_equal "Do meu jeito", other.reload.name
    # Channels have the names that he chose.
    entitle("geral", "Assunto")
    assert_equal "Geral", Channel.main.name
    put "/api/v1/assistant/channels/temporary-000000000000/title", params: { title: "Oi" }, headers: @token, as: :json
    assert_response :not_found
  end

  # It would be answered with all the powers of the assistant.
  test "a temporary conversation waits for a plugin that knows what it is" do
    post "/api/v1/channels", params: { kind: "temporary", message: { text: "Oi", key: "nova" } }, headers: OWNER, as: :json
    id = response.parsed_body["message_id"]
    get "/api/v1/assistant/inbox", headers: @token
    assert_not_includes response.parsed_body["messages"].pluck("id"), id
    assert_includes messages, id
  end

  test "each message says what its channel is, and what he wants from it" do
    @recipes.update!(instructions: "Guarde aqui")
    say @recipes, "Bolo"
    post "/api/v1/channels", params: { kind: "temporary", message: { text: "Oi", key: "b" } }, headers: OWNER, as: :json
    capture "Comprar pão"
    assert_equal [ [ "receitas", "channel", "Guarde aqui", nil ], [ Channel.last.key, "temporary", nil, nil ], [ "geral", "channel", nil, "task" ] ],
      inbox["messages"].map { |message| message.values_at("channel", "kind", "instructions", "intent") }
  end

  test "a capture waits until its channel is free, and nothing else waits for it" do
    working "geral", true
    first = capture("Comprar pão")
    second = capture("Regar as plantas")
    assert_empty messages
    said = say(@main, "Oi")
    other = say(@recipes, "Bolo")
    assert_equal [ said, other ], messages
    confirm messages: [ said, other ]
    assert_empty messages

    write "geral", "Oi"
    working "geral", false
    2.times { assert_equal [ first ], messages }
    # What he says now goes first, or it would interrupt the capture.
    said = say(@main, "Espera")
    assert_equal [ said ], messages
    confirm messages: [ said ]
    write "geral", "Certo"
    assert_equal [ first ], messages
    confirm messages: [ first ]
    working "geral", true
    write "geral", "**Tarefa criada**"
    assert_empty messages
    working "geral", false
    assert_equal [ second ], messages
  end

  test "a capture gives the assistant a moment to say that it has started" do
    freeze_time
    first, second = capture("Comprar pão"), capture("Regar as plantas")
    confirm messages: [ first ]
    assert_empty messages
    travel 3.seconds + 1
    assert_equal [ second ], messages
  end

  test "captures of different channels don't wait for each other" do
    first = capture("Comprar pão")
    notes = Channel.add("notas", "Notas")
    second = capture("Regar as plantas")
    assert_equal [ first, second ], messages
    notes.update!(working: true)
    assert_equal [ first ], messages
  end

  test "the wait of the assistant ends when a capture can be taken" do
    working "geral", true
    id = capture("Comprar pão")
    later { @main.reload.update!(working: false) }
    assert_equal [ id ], quickly { inbox(wait: 10)["messages"].pluck("id") }
  end

  test "the assistant is told what to forget until it has" do
    temporary = start("Oi")
    assert_empty inbox["forgotten"]
    remove @recipes
    remove temporary
    2.times { assert_equal [ "receitas", temporary.key ], inbox["forgotten"] }

    confirm forgotten: [ "receitas", "geral", "outra" ]
    assert_equal [ temporary.key ], inbox["forgotten"]
    # An older plugin never confirms them.
    confirm messages: []
    assert_equal [ temporary.key ], inbox["forgotten"]
    confirm forgotten: [ temporary.key ]
    assert_empty inbox["forgotten"]
    # The key of a channel can still be used somewhere.
    assert_equal %w[ geral receitas ], Channel.pluck(:key)
    assert_equal [ "Geral" ], channels.pluck("name")
  end

  test "deleting ends the wait of the assistant, but not again and again" do
    inbox
    later { remove @recipes.reload }
    assert_equal [ "receitas" ], quickly { inbox(wait: 10)["forgotten"] }
    # It was deleted during the last request, so this one still answers at once.
    assert_equal [ "receitas" ], quickly { inbox(wait: 10)["forgotten"] }
    started = Waiting.clock
    assert_equal [ "receitas" ], inbox(wait: 1)["forgotten"]
    assert_operator Waiting.clock - started, :>=, 1
  end

  test "deleting while the assistant was away is told as soon as it is back" do
    inbox
    travel 1.minute
    remove @recipes
    travel 1.minute
    assert_equal [ "receitas" ], quickly { inbox(wait: 10)["forgotten"] }
  end

  test "what still comes to a deleted channel goes to the main one" do
    remove @recipes
    key = upload(path: "/api/v1/assistant/attachments", headers: @token)
    id = write("receitas", "Bolo pro", writing: true, attachments: [ key ])
    patch "/api/v1/assistant/messages/#{id}", params: { text: "Bolo pronto" }, headers: @token, as: :json
    assert_response :no_content
    message = feed["messages"]["saved"].sole
    assert_equal [ @main.id, "Bolo pronto", "done", 1 ], [ *message.values_at("channel_id", "text", "state"), message["attachments"].size ]
    assert_equal [ { "title" => "Geral", "body" => "Bolo pronto", "path" => "/conversas/#{@main.id}" } ], told.map { |notification| notification.slice("title", "body", "path") }

    id = write("receitas", "Posso?", question: { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] })
    assert_equal [ "Posso?" ], told.pluck("body")
    question = Message.find(id).questions.sole
    question.answer(question.options.sole)
    assert_equal [ [ "clarify:1", "geral" ] ], inbox["answers"].map { |answer| answer.values_at("key", "channel") }
  end

  test "work in a deleted channel shows in the main one, and never ends the work there" do
    remove @recipes
    before = whole_feed
    working "receitas", true
    assert_equal [ true ], feed(before)["channels"]["saved"].pluck("working")
    write "receitas", "Vou procurar"
    write "receitas", "Achei"
    assert_empty told
    before = whole_feed
    working "receitas", false
    assert_equal [ false ], feed(before)["channels"]["saved"].pluck("working")
    assert_equal [ "Achei" ], told.pluck("body")

    working "geral", true
    working "receitas", true
    write "geral", "Anotado"
    working "receitas", false
    assert_equal [ true ], channels.pluck("working")
    assert_empty told
    working "geral", false
    assert_equal [ "Anotado" ], told.pluck("body")

    # It started again before he was told.
    write "receitas", "Mais uma"
    working "receitas", true
    assert_empty told
    working "receitas", false
    assert_equal [ "Mais uma" ], told.pluck("body")

    # Nothing shows as working after the assistant starts again, or has forgotten it.
    working "receitas", true
    write "receitas", "Vou procurar"
    start_over
    assert_equal [ false ], channels.pluck("working")
    [ true, false ].each { |working| working "geral", working }
    assert_empty told
    working "receitas", true
    confirm forgotten: [ "receitas" ]
    assert_equal [ false ], channels.pluck("working")
  end

  test "what still comes to a deleted temporary conversation is dropped" do
    temporary = start("Oi")
    id = write(temporary.key, "Ol", writing: true)
    remove temporary
    clear_enqueued_jobs
    2.times do
      post "/api/v1/assistant/messages", params: { channel: temporary.key, text: "Olá" }, headers: @token, as: :json
      assert_response :not_found
      patch "/api/v1/assistant/channels/#{temporary.key}", params: { working: true }, headers: @token, as: :json
      assert_response :not_found
      patch "/api/v1/assistant/messages/#{id}", params: { text: "Olá" }, headers: @token, as: :json
      assert_response :not_found
      # Also after its row is gone.
      confirm forgotten: [ temporary.key ]
    end
    assert_equal [ 0, 2 ], [ Message.count, Channel.count ]
    assert_no_enqueued_jobs
    assert_equal [ false, false ], channels.pluck("working")
  end

  test "deleting stops what the assistant is doing there" do
    working "receitas", true
    remove @recipes
    assert_equal [ "receitas" ], inbox["stops"].pluck("channel")
    assert_equal [ false ], channels.pluck("working")
    confirm stops: inbox["stops"]
    assert_empty inbox["stops"]

    # It took the message, and didn't say yet that it is working.
    temporary = start("Oi")
    confirm messages: [ Message.last.id ]
    remove temporary
    assert_equal [ temporary.key ], inbox["stops"].pluck("channel")
    confirm forgotten: [ temporary.key ]
    assert_empty inbox["stops"]
  end

  test "with nothing to stop there is no stop, which would be answered in the main channel" do
    temporary = start("Oi")
    remove temporary
    confirm messages: [ say(@recipes, "Bolo") ]
    write "receitas", "Anotado"
    remove @recipes
    assert_empty inbox["stops"]
    assert_empty inbox["messages"]
  end

  test "what was waiting in a deleted channel goes away with it" do
    write "receitas", "Posso?", question: { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] }
    write "receitas", "", questions: [ { key: "action:1", text: "Criar", options: [ { label: "Criar", value: "1" } ] } ]
    Question.all.each { |question| question.answer(question.options.sole) }
    spoken = write("receitas", "Pronto")
    post "/api/v1/messages/#{spoken}/speech", headers: OWNER
    say @recipes, "Bolo"
    capture_id = capture("Comprar pão")
    assert_equal [ 2, 2, 1 ], inbox.values_at("messages", "answers", "speeches").map(&:size)
    clear = remove(@recipes)
    assert_equal [ [ capture_id ], [], [] ], [ messages, *inbox.values_at("answers", "speeches") ], clear

    patch "/api/v1/assistant/questions/action:1", params: { outcome: "done" }, headers: @token, as: :json
    assert_response :not_found
    delete "/api/v1/assistant/questions/clarify:1", headers: @token
    assert_response :not_found
    put "/api/v1/assistant/messages/#{spoken}/speech", params: { failed: true }, headers: @token, as: :json
    assert_response :not_found
    # They were still to be told, and there is nothing to tell anymore.
    assert_empty told
  end

  test "a notification that was about to leave has nothing to say anymore" do
    temporary = start("Oi")
    write temporary.key, "Olá"
    write temporary.key, "Posso?", question: { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] }
    perform_enqueued_jobs only: NotifyJob
    assert_enqueued_jobs 1, only: SendNotificationJob
    write temporary.key, "Oi de novo"
    remove temporary
    confirm forgotten: [ temporary.key ]
    assert_empty told
  end

  test "the assistant starts over with the channels that still exist" do
    temporary = start("Oi")
    remove @recipes
    start_over
    assert_equal [ "geral", temporary.key ], response.parsed_body["channels"].pluck("key")
    assert_equal [ "receitas" ], inbox["forgotten"]
  end

  private
    def say(channel, text)
      post "/api/v1/channels/#{channel.id}/messages", params: { text:, key: SecureRandom.uuid }, headers: OWNER, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def capture(text)
      post "/api/v1/captures", params: { intent: "task", text:, key: SecureRandom.uuid }, headers: OWNER, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def start(text)
      post "/api/v1/channels", params: { kind: "temporary", message: { text:, key: SecureRandom.uuid } }, headers: OWNER, as: :json
      Channel.find(response.parsed_body["id"])
    end

    def remove(channel)
      delete "/api/v1/channels/#{channel.id}", headers: OWNER
      assert_response :no_content
    end

    def write(key, text, **more)
      post "/api/v1/assistant/messages", params: { channel: key, text:, **more }, headers: @token, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def working(key, working)
      patch "/api/v1/assistant/channels/#{key}", params: { working: }, headers: @token, as: :json
      assert_response :no_content
    end

    def entitle(key, title)
      put "/api/v1/assistant/channels/#{key}/title", params: { title: }, headers: @token, as: :json
      assert_response :no_content
    end

    def confirm(**taken)
      put "/api/v1/assistant/inbox", params: taken, headers: @token, as: :json
      assert_response :no_content
    end

    def start_over = post("/api/v1/assistant/inbox", headers: @token)

    def inbox(**params)
      get "/api/v1/assistant/inbox", params: { temporary: 1, **params }, headers: @token
      assert_response :success
      response.parsed_body
    end

    def messages = inbox["messages"].pluck("id")

    def whole_feed(after = {})
      get "/api/v1/changes", params: { epoch: after["epoch"], since: after["cursor"] }
      response.parsed_body
    end

    def feed(after = {}) = whole_feed(after)["collections"]
    def channels = feed["channels"]["saved"]

    # Does it while a request is waiting.
    def later(&)
      @later = Thread.new { sleep 0.3; ActiveRecord::Base.connection_pool.with_connection(&) }
    end

    def quickly
      started = Waiting.clock
      yield.tap { assert_operator Waiting.clock - started, :<, 3 }
    ensure
      @later&.join
    end

    # The notifications since the last time.
    def told
      perform_enqueued_jobs while enqueued_jobs.any?
      @push.received.dup.tap { @push.received.clear }
    end
end
