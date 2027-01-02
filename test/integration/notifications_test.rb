require "test_helper"
require_relative "../support/push_helper"
require_relative "../support/file_helper"

class NotificationsTest < ActionDispatch::IntegrationTest
  include PushHelper
  include FileHelper
  include ActiveJob::TestHelper

  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
    subscribe "iphone"
  end

  test "a turn with many messages is one notification, with the last one" do
    working true
    write "Vou procurar"
    write "Achei, vou anotar"
    assert_empty told
    id = write("Anot", writing: true)
    edit id, "**Anotado** em [Casa](https://example.com)"
    assert_empty told
    working false
    assert_equal [ "Anotado em Casa" ], told
    working false
    assert_empty told
  end

  test "says which conversation it is and opens it" do
    subscribe "mac"
    write "Bom dia"
    tell
    path, tag = "/conversas/#{@channel.id}", "channel-#{@channel.id}"
    assert_equal %w[ iphone mac ].map { |device| { "device" => device, "title" => "Notas", "body" => "Bom dia", "path" => path, "tag" => tag } }, @push.received
  end

  test "a question doesn't wait for the end of the turn" do
    working true
    write "Vou publicar"
    ask "Posso publicar?"
    assert_equal [ "Posso publicar?" ], told
    write "Publicado"
    assert_empty told
    working false
    assert_equal [ "Publicado" ], told
  end

  test "neither does a question that he answers by writing" do
    working true
    write "Quais?\n\n- 1: Pão\n- 2: Leite", waiting: true
    assert_equal [ "Quais? 1: Pão 2: Leite" ], told
    working false
    assert_empty told
  end

  test "a quiet message isn't told, and doesn't take the place of the answer" do
    working true
    write "Anotado"
    working false
    write "Skill atualizada", quiet: true
    assert_equal [ "Anotado" ], told
    write "Skill atualizada de novo", quiet: true
    assert_empty told
  end

  test "who saw a quiet message saw the answer above it" do
    write "Anotado"
    read write("Skill atualizada", quiet: true)
    assert_empty told
  end

  test "a turn that ends in a question isn't told twice" do
    working true
    ask "Posso publicar?"
    assert_equal [ "Posso publicar?" ], told
    working false
    assert_empty told
  end

  test "a question he answered meanwhile isn't told" do
    working true
    ask "Posso publicar?"
    Question.sole.then { |question| question.answer(question.options.first) }
    assert_empty told
  end

  test "tells a scheduled message, and only once when it comes in parts" do
    write "Lembrete: regar as plantas"
    assert_equal [ "Lembrete: regar as plantas" ], told
    write "Primeira parte"
    write "Segunda parte"
    assert_equal [ "Segunda parte" ], told

    id = write("Bom", writing: true)
    assert_empty told
    edit id, "Bom dia"
    assert_equal [ "Bom dia" ], told
  end

  test "goes on waiting when the work stops only for a moment" do
    working true
    write "Vou procurar"
    working false
    working true
    assert_empty told
    write "Achei"
    working false
    assert_equal [ "Achei" ], told
  end

  test "says what came when there is no text" do
    jpeg = photo(40, 30)
    {
      [ jpeg ] => "Foto", [ jpeg ] * 3 => "3 fotos", [ VIDEO ] => "Vídeo", [ VIDEO ] * 2 => "2 vídeos", [ AUDIO ] => "Áudio",
      [ PDF ] => "relatório.pdf", [ PDF ] * 2 => "2 arquivos", [ jpeg, PDF ] => "2 arquivos"
    }.each do |files, body|
      write_files(*files)
      assert_equal [ body ], told
      read Message.last.id
      # Or the next photos would go with these.
      travel 2.minutes
    end
    write_files jpeg, text: "Olha a **horta**"
    assert_equal [ "Olha a horta" ], told
  end

  test "the files of a scheduled message don't take the place of its text" do
    write "Lembrete: regar as plantas"
    write_files PDF
    assert_equal [ "Lembrete: regar as plantas" ], told
    # A slow one, when the text was already told.
    travel 40.seconds
    write_files PDF
    assert_empty told
    travel 40.seconds
    write_files PDF
    assert_empty told

    travel 2.minutes
    write_files PDF
    assert_equal [ "relatório.pdf" ], told
  end

  test "photos that come one by one are told together" do
    3.times { write_files photo(40, 30) }
    assert_equal [ "3 fotos" ], told
    write_files photo(40, 30)
    assert_empty told
  end

  test "nor do the files at the end of a turn, however long it took to write" do
    working true
    id = write("Aqui es", writing: true)
    travel 5.minutes
    edit id, "Aqui está"
    write_files PDF
    working false
    assert_equal [ "Aqui está" ], told
  end

  test "a file is told when he has seen what came before it" do
    working true
    read write("Vou procurar")
    travel 10.seconds
    write_files PDF
    working false
    assert_equal [ "relatório.pdf" ], told
  end

  test "so is the one that answers him, or comes after a quiet message" do
    write "Bom dia"
    assert_equal [ "Bom dia" ], told
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Manda o relatório", key: "a" }, headers: OWNER, as: :json
    write_files PDF
    assert_equal [ "relatório.pdf" ], told

    write "Skill atualizada", quiet: true
    write_files PDF
    assert_equal [ "relatório.pdf" ], told
  end

  test "waits a few seconds, so a device that shows the conversation can say so" do
    freeze_time
    assert_enqueued_with(job: NotifyJob, at: NotifyJob::WAIT.from_now) { write "Oi" }
    working true
    assert_enqueued_with(job: NotifyJob, at: NotifyJob::WAIT.from_now) { ask "Posso?" }
  end

  test "says nothing when he saw the end" do
    working true
    id = write("Anotado")
    working false
    read id
    assert_empty told

    ask "Posso?"
    read Message.last.id
    assert_empty told
  end

  test "tells the end to who left in the middle of the answer" do
    working true
    first = write("Vou procurar")
    id = write("Anot", writing: true)
    # The page tells what it has: the words of an answer that didn't end don't count.
    read first
    read id
    edit id, "Anotado"
    working false
    assert_equal [ "Anotado" ], told
  end

  test "a page from before this version only marks the channel as read" do
    write "Oi"
    read nil
    assert_equal [ "Oi" ], told
  end

  test "a message of another channel isn't taken as read here" do
    other = Channel.add("blog", "Blog").messages.create!(author: "assistant", text: "Rascunho", state: "done", sent_at: Time.current)
    write "Oi"
    read other.id + 100
    read other.id
    assert_equal [ "Oi" ], told
  end

  test "a channel can be silent, and what it had isn't told later" do
    patch "/api/v1/channels/#{@channel.id}", params: { notifies: false }, headers: OWNER, as: :json
    assert_response :no_content
    write "Oi"
    assert_empty told

    patch "/api/v1/channels/#{@channel.id}", params: { notifies: true }, headers: OWNER, as: :json
    working true
    working false
    assert_empty told
    write "Oi de novo"
    assert_equal [ "Oi de novo" ], told
  end

  test "his own messages aren't told" do
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Anota", key: "a" }, headers: OWNER, as: :json
    working true
    working false
    assert_empty told
  end

  test "nothing old after the assistant starts again" do
    working true
    write "Vou procurar"
    write "Ach", writing: true
    post "/api/v1/assistant/inbox", headers: @token
    assert_empty told
    write "Voltei"
    assert_equal [ "Voltei" ], told
  end

  test "a turn without messages after a restart doesn't tell what was before it" do
    working true
    write "Vou procurar"
    post "/api/v1/assistant/inbox", headers: @token
    working true
    working false
    assert_empty told
  end

  test "an answer that goes on after Lifeboard starts again is still told" do
    working true
    id = write("Anot", writing: true)
    post "/api/v1/assistant/inbox", headers: @token
    working true
    edit id, "Anotado"
    working false
    assert_equal [ "Anotado" ], told
  end

  test "nothing old on the first subscription" do
    PushSubscription.destroy_all
    write "Antiga"
    assert_empty told
    put "/api/v1/push_subscription", params: @push.subscribe("mac"), headers: OWNER, as: :json
    assert_response :no_content
    working true
    working false
    assert_empty told
    write "Nova"
    assert_equal [ "Nova" ], told
  end

  test "a device that is gone is removed, and the others are still told" do
    gone = PushSubscription.sole
    @push.status = 410
    write "Oi"
    tell
    assert_not PushSubscription.exists?(gone.id)

    @push.status = 201
    subscribe "mac"
    write "Oi de novo"
    assert_equal [ "Oi de novo" ], told
  end

  test "a failure is tried again a few times and then given up" do
    @push.status = 503
    write "Oi"
    tell
    assert_equal 4, @push.requests.size
    assert_equal 1, PushSubscription.count
  end

  test "the settings have the key for the devices and the channels" do
    Channel.add("blog", "Blog")
    @channel.notify_with("none")
    get "/api/v1/notifications", headers: OWNER
    assert_equal({
      "public_key" => PushKey.current.public_key, "app" => false,
      "channels" => [ { "id" => @channel.id, "name" => "Notas", "notifies" => false, "alert" => "none" }, { "id" => Channel.last.id, "name" => "Blog", "notifies" => true, "alert" => "sound" } ]
    }, response.parsed_body)
  end

  test "a device can be turned off, and refused" do
    device = @push.subscribe("iphone")
    delete "/api/v1/push_subscription", params: { endpoint: "#{@push.url}/another" }, headers: OWNER, as: :json
    assert_equal 1, PushSubscription.count
    delete "/api/v1/push_subscription", params: { endpoint: device[:endpoint] }, headers: OWNER, as: :json
    assert_response :no_content
    assert_empty PushSubscription.all

    [ { **device, endpoint: "https://example.com/a" }, { **device, auth: "" }, {} ].each do |params|
      put "/api/v1/push_subscription", params:, headers: OWNER, as: :json
      assert_response :unprocessable_content
    end
  end

  test "nobody else can see or change anything" do
    requests = [ [ :get, "/api/v1/notifications" ], [ :put, "/api/v1/push_subscription" ], [ :delete, "/api/v1/push_subscription" ], [ :patch, "/api/v1/channels/#{@channel.id}" ] ]
    strangers = [ OWNER.merge("Tailscale-User-Login" => "outra@example.com"), OWNER.except("Tailscale-User-Login") ]
    [ *requests.product(strangers), *requests.drop(1).product([ OWNER.except("X-Lifeboard") ]) ].each do |(method, path), headers|
      public_send(method, path, params: { notifies: false, **@push.subscribe("mac") }, headers:)
      assert_response :forbidden, "#{method} #{path}"
    end
    assert_equal [ 1, true ], [ PushSubscription.count, @channel.reload.notifies ]
  end

  test "devices don't get any of it with their copy" do
    before = Change.maximum(:id)
    @channel.settle(10)
    patch "/api/v1/channels/#{@channel.id}", params: { notifies: false }, headers: OWNER, as: :json
    assert_equal before, Change.maximum(:id)
    assert_equal %i[ id name position read_at working doing kind instructions main ], @channel.reload.to_device.keys
  end

  test "the log has no address, key or text of a message" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    ActiveJob::Base.logger.broadcast_to(logger) unless ActiveJob::Base.logger.equal?(Rails.logger)
    device = @push.subscribe("mac")
    put "/api/v1/push_subscription", params: device, headers: OWNER, as: :json
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Segredo meu", key: "a" }, headers: OWNER, as: :json
    working true
    ask "Segredo dele"
    @push.status = 500
    tell
    delete "/api/v1/push_subscription", params: { endpoint: device[:endpoint] }, headers: OWNER, as: :json

    assert_includes log.string, "Notification not sent: answered 500"
    [ *device.values, "Segredo", "Agora não" ].each { |value| assert_not log.string.include?(value), "The log has #{value}" }
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def write(text, **more)
      post "/api/v1/assistant/messages", params: { channel: "notas", text:, **more }, headers: @token, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def write_files(*files, text: "")
      keys = files.map { |content| upload(content, path: "/api/v1/assistant/attachments", headers: @token) }
      write text, attachments: keys
    end

    def ask(text)
      write text, question: { key: "clarify:#{SecureRandom.hex(4)}", options: [ { label: "Pode", value: "0" }, { label: "Agora não", value: "1" } ] }
    end

    def edit(id, text, writing: false)
      patch "/api/v1/assistant/messages/#{id}", params: { text:, writing: }, headers: @token, as: :json
      assert_response :no_content
    end

    def working(working)
      patch "/api/v1/assistant/channels/notas", params: { working: }, headers: @token, as: :json
      assert_response :no_content
    end

    # What the page of the conversation sends, with the last message that ended.
    def read(message_id)
      put "/api/v1/channels/#{@channel.id}/reading", params: { message_id: }.compact, headers: OWNER, as: :json
      assert_response :no_content
    end

    # As if a few seconds went by.
    def tell
      perform_enqueued_jobs while enqueued_jobs.any?
    end

    # The notifications since the last time.
    def told
      tell
      @push.received.map { |notification| notification["body"] }.tap { @push.received.clear }
    end
end
