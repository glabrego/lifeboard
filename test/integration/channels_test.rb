require "test_helper"
require_relative "../support/file_helper"

# What he does with the channels and the temporary conversations, from the screen.
class ChannelsTest < ActionDispatch::IntegrationTest
  include FileHelper

  setup { @main = Channel.add("geral", "Geral") }

  test "creates a channel, with a key that comes from its name" do
    id = open_channel(" Receitas  da vó ", instructions: " Com ingredientes e modo de preparo. ")
    assert_response :created
    channel = channels.last
    assert_equal({ "id" => id, "name" => "Receitas da vó", "position" => 2, "read_at" => nil, "working" => false, "doing" => nil, "kind" => "channel", "instructions" => "Com ingredientes e modo de preparo.", "main" => false }, channel)
    assert_equal [ true, false ], channels.pluck("main")

    names = [ "Receitas da vó", "receitas_da_vó", "Receitas da vó 2", "🎂", "日本" ]
    names.each { |name| open_channel name }
    assert_equal %w[ geral receitas-da-vo receitas-da-vo-2 receitas-da-vo-3 receitas-da-vo-2-2 canal canal-2 ], Channel.order(:id).pluck(:key)
    assert_equal names, channels.last(5).pluck("name")
  end

  test "the same request sent again answers with the same channel" do
    key = SecureRandom.uuid
    id = open_channel("Receitas", key:)
    assert_equal id, open_channel("Receitas", key:)
    assert_response :created
    rename id, name: "Doces"
    assert_equal id, open_channel("Receitas", key:)
    assert_equal [ "Geral", "Doces" ], channels.pluck("name")
    delete "/api/v1/channels/#{id}", headers: OWNER
    assert_equal id, open_channel("Receitas", key:)
    assert_equal [ "Geral" ], channels.pluck("name")
  end

  test "refuses a channel without a good name, key or kind, and keeps nothing of it" do
    fine = { kind: "channel", key: "a", name: "Receitas" }
    [
      fine.except(:name), { **fine, name: "  " }, { **fine, name: "a" * 61 }, { **fine, name: { a: 1 } }, fine.except(:key), { **fine, key: "" },
      fine.except(:kind), { **fine, kind: "outro" }, { **fine, instructions: "a" * 4001 }, {}
    ].each do |params|
      post "/api/v1/channels", params:, headers: OWNER, as: :json
      assert_equal [ 422, "invalid" ], refusal, params.inspect.truncate(80)
    end
    assert_equal 1, Channel.count
    # The key wasn't spent.
    post "/api/v1/channels", params: { **fine, name: "a" * 60, instructions: "a" * 4000 }, headers: OWNER, as: :json
    assert_response :created
  end

  test "changes only what was sent, and the devices get it" do
    id = open_channel("Receitas", instructions: "Guarde aqui")
    before = Change.maximum(:id)
    rename id, notifies: false
    assert_response :no_content
    assert_equal [ before, false ], [ Change.maximum(:id), Channel.find(id).notifies ]

    rename id, name: "Doces"
    assert_equal [ [ "Doces", "Guarde aqui" ] ], changed(before).map { |channel| channel.values_at("name", "instructions") }
    rename id, name: "Doces e bolos", instructions: "Só doces"
    assert_equal [ "Doces e bolos", "Só doces" ], channels.last.values_at("name", "instructions")
    rename id, instructions: ""
    assert_equal [ "Doces e bolos", nil ], channels.last.values_at("name", "instructions")
    assert_equal [ "receitas", false ], Channel.find(id).then { |channel| [ channel.key, channel.notifies ] }

    before = Change.maximum(:id)
    [ { name: " " }, { name: nil }, { name: "a" * 61, notifies: true }, { name: "Bolos", instructions: "a" * 4001 } ].each do |params|
      rename id, **params
      assert_equal [ 422, "invalid" ], refusal
    end
    rename id, name: "Doces e bolos"
    rename id
    assert_response :no_content
    assert_equal [ before, false ], [ Change.maximum(:id), Channel.find(id).notifies ]
    rename @main.id, name: "Casa"
    assert_equal [ "Casa", true ], channels.first.values_at("name", "main")
    assert @main.reload.notifies
  end

  test "a channel from before the limit of the name still works" do
    @main.update_columns(name: "a" * 80)
    put "/api/v1/channels/#{@main.id}/reading", headers: OWNER
    assert_response :no_content
    @main.reload.update!(working: true)
  end

  test "a temporary conversation starts with its first message" do
    file, key = upload, SecureRandom.uuid
    2.times do
      start "Qual a diferença entre **AAC** e MP3?", key:, attachments: [ file ]
      assert_response :created
      assert_equal({ "id" => Channel.last.id, "message_id" => Message.sole.id }, response.parsed_body)
    end
    channel = channels.last
    assert_equal [ 2, "Qual a diferença entre AAC e MP3?", "temporary", nil, false ], [ channels.size, *channel.values_at("name", "kind", "instructions", "main") ]
    assert_match(/\Atemporary-\h{12}\z/, Channel.last.key)
    message = feed["messages"]["saved"].sole
    assert_equal [ channel["id"], "owner", "waiting", nil, [ "relatório.pdf" ] ], [ *message.values_at("channel_id", "author", "state", "intent"), message["attachments"].pluck("name") ]

    # It goes on as any other.
    post "/api/v1/channels/#{channel["id"]}/messages", params: { text: "E o Opus?", key: "b" }, headers: OWNER, as: :json
    assert_response :created
    rename channel["id"], name: "Formatos de áudio"
    assert_equal "Formatos de áudio", channels.last["name"]
    rename channel["id"], instructions: "Seja breve"
    assert_equal [ 422, "invalid" ], refusal
  end

  test "an empty temporary conversation never exists" do
    [ { text: " ", key: "a" }, { text: "Oi", key: "" }, { text: "Oi" }, { text: "a" * 100_001, key: "a" }, {}, nil, "Oi" ].each do |message|
      post "/api/v1/channels", params: { kind: "temporary", message: }, headers: OWNER, as: :json
      assert_equal [ 422, "invalid" ], refusal, message.inspect.truncate(80)
    end
    start "Oi", attachments: [ SecureRandom.uuid ]
    assert_equal [ 422, "missing_attachment" ], refusal
    start "Oi", attachments: [ record ]
    assert_equal [ 422, "invalid" ], refusal
    assert_equal [ 1, 0 ], [ Channel.count, Message.count ]
  end

  test "its name is the beginning of what he said, in one line" do
    long = "Quais são as plantas que aguentam bem um apartamento sem sol direto?"
    {
      "# Ideias\n\n- [Presente](https://example.com) até R$ 150" => "Ideias Presente até R$ 150",
      long => "Quais são as plantas que aguentam bem um apartamento sem…", "a" * 70 => "#{"a" * 59}…", "a" * 60 => "a" * 60,
      "A senha é ||girassol|| mesmo?" => "A senha é mesmo?", "||girassol||" => "Conversa temporária", "/help" => "/help"
    }.each do |text, name|
      start text
      assert_equal name, channels.last["name"]
    end
  end

  test "without words, its name says what he sent" do
    start "", attachments: [ upload(photo(40, 30), name: "IMG_1301.jpeg"), upload ]
    start "", attachments: [ upload(name: "relatório anual.pdf"), upload(photo(40, 30)) ]
    start "", attachments: [ upload(name: "#{"a" * 80}.pdf") ]
    start "", attachments: [ record ]
    start "||girassol||", attachments: [ upload ]
    assert_equal [ "Foto", "relatório anual.pdf", "#{"a" * 59}…", "Áudio", "relatório.pdf" ], channels.drop(1).pluck("name")
  end

  test "a capture goes to the notes, or to the main channel when there are none" do
    capture "Trocar o filtro", intent: "task"
    assert_response :created
    assert_equal({ "id" => Message.sole.id, "channel_id" => @main.id }, response.parsed_body)

    notes = Channel.add("notas", "Notas")
    2.times { capture "Dentista na sexta", intent: "event", key: "same" }
    assert_response :created
    assert_equal({ "id" => Message.last.id, "channel_id" => notes.id }, response.parsed_body)
    capture "", intent: "task", attachments: [ record ]
    assert_response :created
    assert_equal [ [ "Trocar o filtro", "task" ], [ "Dentista na sexta", "event" ], [ "", "task" ] ], feed["messages"]["saved"].map { |message| message.values_at("text", "intent") }

    delete "/api/v1/channels/#{notes.id}", headers: OWNER
    capture "Comprar pão", intent: "task"
    assert_equal @main.id, response.parsed_body["channel_id"]
  end

  test "refuses a capture that says nothing, or not what to do with it" do
    [ { text: "" }, { intent: "outro" }, { intent: nil }, { intent: "" }, { key: "" }, { attachments: [ SecureRandom.uuid ] } ].each do |wrong|
      capture "Oi", intent: "task", **wrong
      assert_equal [ 422, wrong[:attachments] ? "missing_attachment" : "invalid" ], refusal, wrong.inspect
    end
    assert_empty Message.all
    Channel.delete_all
    capture "Oi", intent: "task"
    assert_response :not_found
  end

  test "deletes a channel with its messages and files, and the devices are told" do
    id = open_channel("Receitas", instructions: "Guarde aqui")
    say id, "Bolo", attachments: [ upload(photo(40, 30)), upload ]
    say id, "Pão"
    say @main.id, "Fica", attachments: [ upload ]
    Message.first.ask([ { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] } ])
    ids = Message.where(channel_id: id).ids
    first = whole_feed

    2.times do
      delete "/api/v1/channels/#{id}", headers: OWNER
      assert_response :no_content
    end
    after = feed(first)
    assert_equal [ [ id ], [] ], after["channels"].values_at("deleted", "saved")
    assert_equal [ ids, [] ], after["messages"].then { |messages| [ messages["deleted"].sort, messages["saved"] ] }
    assert_equal [ Message.sole.attachments.sole.original ], Rails.configuration.x.files_path.glob("**/*").select(&:file?)
    assert_equal [ 0, 0 ], [ Question.count, QuestionOption.count ]
    # Nothing of what he wrote stays in the row either.
    assert_equal [ "receitas", nil ], Channel.find(id).then { |channel| [ channel.name, channel.instructions ] }

    # A device that starts over doesn't get it.
    assert_equal [ [ @main.id ], [ "Fica" ] ], [ channels.pluck("id"), feed["messages"]["saved"].pluck("text") ]
    get "/api/v1/notifications", headers: OWNER
    assert_equal [ @main.id ], response.parsed_body["channels"].pluck("id")
  end

  test "nothing can be done in a channel that was deleted" do
    id = open_channel("Receitas")
    delete "/api/v1/channels/#{id}", headers: OWNER
    before = [ Change.maximum(:id), Channel.find(id).attributes ]
    say id, "Oi"
    assert_response :not_found
    rename id, name: "Doces"
    assert_response :not_found
    put "/api/v1/channels/#{id}/reading", headers: OWNER
    assert_response :not_found
    post "/api/v1/channels/#{id}/stop", headers: OWNER
    assert_response :not_found
    delete "/api/v1/channels/0", headers: OWNER
    assert_response :no_content
    assert_equal before, [ Change.maximum(:id), Channel.find(id).attributes ]
  end

  test "what a request that was already running still changes doesn't bring it back" do
    late = Channel.find(open_channel("Receitas"))
    message = late.messages.create!(author: "assistant", text: "Bol", state: "writing", sent_at: Time.current)
    first = whole_feed
    delete "/api/v1/channels/#{late.id}", headers: OWNER
    late.update!(working: true)
    message.update!(text: "Bolo")
    after = feed(first)
    assert_equal [ [ late.id ], [], [ message.id ], [] ], [ *after["channels"].values_at("deleted", "saved"), *after["messages"].values_at("deleted", "saved") ]
  end

  test "the main channel stays, also when it isn't alone" do
    other = open_channel("Receitas")
    start "Oi"
    delete "/api/v1/channels/#{@main.id}", headers: OWNER
    assert_equal [ 422, "main_channel" ], refusal
    delete "/api/v1/channels/#{other}", headers: OWNER
    assert_response :no_content
    delete "/api/v1/channels/#{@main.id}", headers: OWNER
    assert_equal [ 422, "main_channel" ], refusal
    assert_equal [ true, false ], channels.pluck("main")
  end

  test "the key of a deleted channel isn't used again" do
    delete "/api/v1/channels/#{open_channel("Receitas")}", headers: OWNER
    assert_raises(ActiveRecord::RecordInvalid) { Channel.add("receitas", "Receitas") }
    open_channel "Receitas"
    assert_equal [ "receitas-2", "Receitas" ], Channel.last.then { |channel| [ channel.key, channel.name ] }
  end

  test "temporary conversations aren't among the notifications of the settings" do
    start "Oi"
    get "/api/v1/notifications", headers: OWNER
    assert_equal [ "Geral" ], response.parsed_body["channels"].pluck("name")
  end

  test "only the owner, from Lifeboard itself" do
    [ [ :post, "/api/v1/channels" ], [ :patch, "/api/v1/channels/#{@main.id}" ], [ :delete, "/api/v1/channels/#{@main.id}" ], [ :post, "/api/v1/captures" ] ].each do |method, path|
      [ OWNER.merge("Tailscale-User-Login" => "outra@example.com"), OWNER.except("X-Lifeboard") ].each do |headers|
        public_send(method, path, params: { kind: "channel", key: "a", name: "Receitas", intent: "task", text: "Oi" }, headers:, as: :json)
        assert_response :forbidden, "#{method} #{path}"
      end
    end
    assert_equal [ 1, 0, "Geral" ], [ Channel.count, Message.count, @main.reload.name ]
  end

  test "the log has no name, instructions or text" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    id = open_channel("Segredo um", instructions: "Segredo dois")
    rename id, name: "Segredo três", instructions: "Segredo quatro"
    start "Segredo cinco"
    capture "Segredo seis", intent: "task"
    delete "/api/v1/channels/#{id}", headers: OWNER
    assert_includes log.string, "/api/v1/captures"
    assert_not_includes log.string, "Segredo"
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def open_channel(name, key: SecureRandom.uuid, **more)
      post "/api/v1/channels", params: { kind: "channel", key:, name:, **more }, headers: OWNER, as: :json
      response.parsed_body["id"]
    end

    def start(text, key: SecureRandom.uuid, **more) = post("/api/v1/channels", params: { kind: "temporary", message: { text:, key:, **more } }, headers: OWNER, as: :json)
    def capture(text, key: SecureRandom.uuid, **more) = post("/api/v1/captures", params: { text:, key:, **more }, headers: OWNER, as: :json)
    def say(id, text, **more) = post("/api/v1/channels/#{id}/messages", params: { text:, key: SecureRandom.uuid, **more }, headers: OWNER, as: :json)
    def rename(id, **params) = patch("/api/v1/channels/#{id}", params:, headers: OWNER, as: :json)
    def record = upload(AUDIO, headers: OWNER.merge("X-Voice-Seconds" => "6"))

    def whole_feed(after = {})
      get "/api/v1/changes", params: { epoch: after["epoch"], since: after["cursor"] }
      response.parsed_body
    end

    def feed(after = {}) = whole_feed(after)["collections"]
    def channels = feed["channels"]["saved"]
    def changed(since) = feed("epoch" => Setting.epoch, "cursor" => since)["channels"]["saved"]
    def refusal = [ response.status, response.parsed_body["error"] ]
end
