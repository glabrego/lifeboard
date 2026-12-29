require "test_helper"
require_relative "../support/file_helper"

# What he records, and the answers that are spoken.
class VoicesTest < ActionDispatch::IntegrationTest
  include FileHelper
  include ActiveJob::TestHelper

  # A tone of a second, recorded by the browsers themselves.
  SAFARI, CHROMIUM = %w[ safari.mp4 chromium.webm ].map { |name| Rails.root.join("test/fixtures/voices", name).binread.freeze }

  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
  end

  test "a recording is an audio, although by its content it could be a video" do
    { SAFARI => "audio/mp4", CHROMIUM => "audio/webm", VIDEO => "audio/mp4", AUDIO => "audio/mpeg" }.each do |content, type|
      record content
      assert_response :created
      assert_equal({ "kind" => "voice", "name" => "voz", "type" => type, "bytes" => content.bytesize, "digest" => nil, "width" => nil, "height" => nil, "seconds" => 6, "wave" => nil, "transcript" => nil, "original" => true },
        response.parsed_body.except("id"))
      get "/api/v1/attachments/#{response.parsed_body["id"]}/original", headers: OWNER.merge("Range" => "bytes=0-1")
      assert_equal [ 206, type, content.byteslice(0, 2) ], [ response.status, response.media_type, response.body.b ]
      assert_match(/\Ainline;/, response.headers["content-disposition"])
    end
  end

  test "only what says that it is a voice is one" do
    { SAFARI => "video", AUDIO => "audio" }.each do |content, kind|
      upload content
      assert_equal [ kind, nil ], response.parsed_body.values_at("kind", "seconds")
    end
  end

  test "keeps how loud it is, and only leaves out what isn't a wave" do
    wave = "0123456789abcdef" * 4
    { wave => wave, "0" * 64 => "0" * 64, nil => nil, "" => nil, wave.upcase => nil, wave.chop => nil, "#{wave}0" => nil, "#{wave.chop}g" => nil, "#{"é" * 32}" => nil }.each do |sent, kept|
      record wave: sent
      assert_response :created, sent
      assert_equal [ "voice", kept ], response.parsed_body.values_at("kind", "wave"), sent
    end
    upload AUDIO, headers: OWNER.merge("X-Voice-Wave" => wave)
    assert_equal [ "audio", nil ], response.parsed_body.values_at("kind", "wave")
  end

  test "refuses a recording that isn't a sound, or of an impossible length, and keeps nothing of it" do
    [ PDF, photo(40, 30), "Oi" ].each do |content|
      record content
      assert_equal [ 422, "invalid" ], refusal
    end
    [ "0", "601", "-1", "6.5", "seis", "" ].each do |seconds|
      record seconds: seconds
      assert_equal [ 422, "invalid" ], refusal, seconds
    end
    assert_empty Attachment.all
    assert_empty stored
    [ "1", "600" ].each do |seconds|
      record seconds: seconds
      assert_response :created
    end
  end

  test "a voice is a message by itself" do
    [ [ "Olha", [ record ] ], [ "", [ record, record ] ], [ "", [ record, upload ] ] ].each do |text, attachments|
      say text, attachments: attachments
      assert_equal [ 422, "invalid" ], refusal
    end
    assert_empty Message.all
    say "", attachments: [ record ]
    assert_response :created
    assert_equal [ [ "voice", 6, nil ] ], shown.sole["attachments"].map { |file| file.values_at("kind", "seconds", "transcript") }
  end

  test "asks for the spoken version of an answer, once" do
    id = write("**Pronto.**")
    assert_nil shown.sole["speech"]
    cursor = Change.maximum(:id)
    listen id
    assert_response :no_content
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
    assert_equal "asked", response.parsed_body["collections"]["messages"]["saved"].sole["speech"]

    %w[ asked making ].each do |speech|
      Message.find(id).update!(speech:)
      assert_no_difference(-> { Change.maximum(:id) }) { listen id }
      assert_response :no_content
      assert_equal speech, Message.find(id).speech
    end
    Message.find(id).update!(speech: "failed")
    listen id
    assert_equal "asked", Message.find(id).speech
  end

  test "only an answer with words can be spoken" do
    say "Oi"
    question = { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] }
    refused = [
      Message.sole.id, write("Pela met", writing: true), write("Posso?", question:), write("", attachments: [ send_file ]),
      write("Veja", questions: [ { **question, key: "action:1", text: "Criar" } ]), write("||Sirius||"), write("**||Sirius||** ")
    ]
    refused.each do |id|
      listen id
      assert_equal [ 422, "invalid" ], refusal, Message.find(id).text
      assert_nil Message.find(id).speech
    end
    listen 0
    assert_response :not_found
    listen write("Oi"), headers: OWNER.except("X-Lifeboard")
    assert_response :forbidden
    listen Message.last.id, headers: OWNER.merge("Tailscale-User-Login" => "outra@example.com")
    assert_response :forbidden
  end

  test "the length is of what he reads, without signs and without what is covered" do
    longest = "a" * 9_990
    { "#{longest} bbbbbbbbb" => true, "#{longest} bbbbbbbbbb" => false, "**#{longest}** [bbbbbbbbb](https://example.com/a)" => true, "#{longest} ||#{"b" * 500}|| c" => true }.each do |text, spoken|
      listen write(text)
      assert_equal spoken ? 204 : 422, response.status, text.last(30)
    end
  end

  test "his voice reaches the assistant, and what was understood reaches him" do
    say_by_voice
    message = inbox["messages"].sole
    voice = message["attachments"].sole
    assert_equal [ "", "voice", "audio/mp4" ], [ message["text"], *voice.values_at("kind", "type") ]
    cursor = Change.maximum(:id)
    transcribe voice["id"], " Regar as plantas "
    assert_response :no_content
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
    assert_equal "Regar as plantas", response.parsed_body["collections"]["messages"]["saved"].sole["attachments"].sole["transcript"]

    # The message came again after a restart.
    { "Regar" => "Regar", "" => "", "a" * 100_001 => "a" * 100_000 }.each do |text, kept|
      transcribe voice["id"], text
      assert_equal kept, Attachment.sole.transcript
    end
    assert_no_enqueued_jobs
  end

  test "a temporary conversation that starts with a voice gets its name from it" do
    { "Quais plantas aguentam um **apartamento** sem sol direto na sala?" => "Quais plantas aguentam um apartamento sem sol direto na…", "" => "Áudio" }.each do |heard, name|
      channel = start_by_voice
      assert_equal "Áudio", channel.name
      cursor = Change.maximum(:id)
      transcribe Attachment.last.id, heard
      get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
      assert_equal heard.empty? ? [] : [ name ], response.parsed_body["collections"]["channels"]["saved"].pluck("name")
      assert_equal name, channel.reload.name
    end

    # Only from the first message, and it can be understood in a second try.
    channel, first = Channel.last, Attachment.last.id
    post "/api/v1/channels/#{channel.id}/messages", params: { text: "", key: "b", attachments: [ record ] }, headers: OWNER, as: :json
    transcribe Attachment.last.id, "E no quarto"
    assert_equal "Áudio", channel.reload.name
    transcribe first, "Plantas"
    transcribe first, "Plantas de sombra"
    assert_equal "Plantas", channel.reload.name
  end

  test "the name that he gave stays, and a channel never gets one from a voice" do
    channel = start_by_voice
    patch "/api/v1/channels/#{channel.id}", params: { name: "Jardim" }, headers: OWNER, as: :json
    transcribe Attachment.last.id, "Regar as plantas"
    assert_equal "Jardim", channel.reload.name

    @channel.update!(name: "Áudio")
    say_by_voice
    transcribe Attachment.last.id, "Regar as plantas"
    assert_equal "Áudio", @channel.reload.name
  end

  test "only a voice of his is transcribed" do
    say "", attachments: [ upload ]
    record
    id = write("Pronto")
    give_voice id
    (Attachment.ids + [ 0 ]).each do |file|
      transcribe file, "Outra coisa"
      assert_response :not_found
    end
    assert_empty Attachment.where.not(transcript: nil)
  end

  test "an answer to a voice is spoken when the turn ends" do
    say_by_voice delivered: true
    working true
    write "Vou procurar"
    last = write("Achei **duas**. Quem é? ||Sirius|| `a || b`")
    write "Skill atualizada", quiet: true
    write "", attachments: [ send_file ]
    assert_empty inbox["speeches"]
    working false
    assert_equal [ { "id" => last, "channel" => "notas", "text" => "Achei **duas**. Quem é?   `a || b`" } ], inbox["speeches"]
    assert_equal [ last ], Message.where.not(speech: nil).ids

    # Only once, whatever came of it.
    Message.find(last).update!(speech: "failed")
    2.times { |i| working i.zero? }
    assert_equal "failed", Message.find(last).speech
    give_voice last
    2.times { |i| working i.zero? }
    assert_nil Message.find(last).speech
  end

  test "an answer isn't spoken by itself when he wrote, stopped, or it can't be heard in a minute" do
    unspoken = ->(why, stopped: false, &turn) do
      Message.destroy_all
      say_by_voice delivered: true
      working true
      write "Vou procurar"
      turn.call
      working false, **(stopped ? { stopped: true } : {})
      assert_empty Message.where.not(speech: nil), why
      @channel.update_columns(stop_requested_at: nil)
    end
    unspoken.call("He wrote after it") { say "Deixa" }
    unspoken.call("Another voice wasn't taken yet") do
      say_by_voice
      write "Pronto"
    end
    unspoken.call("He asked to stop") { post "/api/v1/channels/#{@channel.id}/stop", headers: OWNER }
    unspoken.call("He stopped it", stopped: true) { }
    unspoken.call("Too long") { write "a" * 1_201 }
    unspoken.call("Still being written") { write "Ach", writing: true }
    unspoken.call("A question") { write "Posso?", question: { key: "clarify:1", options: [ { label: "Pode", value: "0" } ] } }
    unspoken.call("Suggestions") { write "", questions: [ { key: "action:1", text: "Criar", options: [ { label: "Criar", value: "1" } ] } ] }
    unspoken.call("It started again") { post "/api/v1/assistant/inbox", headers: @token }

    Message.destroy_all
    write "a" * 1_200
    say_by_voice delivered: true
    2.times { |i| working i.zero? }
    assert_nil Message.first.speech, "It came before what he said"
    say "Oi"
    working true
    write "Oi"
    working false
    assert_empty Message.where.not(speech: nil)
    say_by_voice delivered: true
    working true
    write "a" * 1_200
    working false
    assert_equal "asked", Message.last.speech
  end

  test "the voice of an answer is asked for until it is taken, and arrives with it" do
    id = write("Pronto", attachments: [ send_file ])
    listen id
    2.times { assert_equal [ id ], inbox["speeches"].pluck("id") }
    confirm speeches: [ id ]
    assert_empty inbox["speeches"]
    assert_equal "making", shown.sole["speech"]

    cursor = Change.maximum(:id)
    wave = "0f" * 32
    key = send_voice(wave:)
    2.times do
      speak id, attachment: key
      assert_response :no_content
    end
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
    message = response.parsed_body["collections"]["messages"]["saved"].sole
    assert_nil message["speech"]
    assert_equal [ [ "file", nil, nil ], [ "voice", 6, wave ] ], message["attachments"].map { |file| file.values_at("kind", "seconds", "wave") }
    listen id
    assert_response :no_content
    assert_nil Message.sole.speech
  end

  test "a voice that couldn't be made can be asked for again" do
    id = write("Pronto")
    listen id
    confirm speeches: [ id ]
    speak id, failed: true
    assert_equal "failed", shown.sole["speech"]
    listen id
    # Told twice, and the assistant doesn't have the new one yet.
    speak id, failed: true
    assert_equal [ id ], inbox["speeches"].pluck("id")
    # Late, but it arrived.
    give_voice id
    assert_equal [ nil, 1 ], [ Message.sole.speech, Message.sole.attachments.size ]
  end

  test "refuses a voice that isn't one, and one for what isn't there" do
    id = write("Pronto")
    listen id
    confirm speeches: [ id ]
    [ send_file, SecureRandom.uuid, record.tap { |key| say "", attachments: [ key ] } ].each do |key|
      speak id, attachment: key
      assert_equal [ 422, "missing_attachment" ], refusal
    end
    speak id
    assert_response :unprocessable_content
    assert_equal "making", Message.find(id).speech
    [ 0, Message.last.id ].each do |other|
      speak other, attachment: send_voice
      assert_response :not_found
    end
  end

  test "when the assistant starts again, what it doesn't have has failed" do
    lost, kept, unconfirmed, waiting = 4.times.map { |i| write("Resposta #{i}").tap { |id| listen id } }
    confirm speeches: [ lost, kept ]
    [ true, false ].each { |delivered| say_by_voice delivered: }
    say_by_voice delivered: true
    transcribe Attachment.last.id, "Oi"

    post "/api/v1/assistant/inbox", params: { speeches: [ kept, unconfirmed ] }, headers: @token, as: :json
    assert_response :success
    assert_equal %w[ failed making making asked ], [ lost, kept, unconfirmed, waiting ].map { |id| Message.find(id).speech }
    assert_equal [ "", nil, "Oi" ], Attachment.order(:id).pluck(:transcript)

    # As an older one does.
    post "/api/v1/assistant/inbox", headers: @token
    assert_equal %w[ failed failed failed asked ], [ lost, kept, unconfirmed, waiting ].map { |id| Message.find(id).speech }
    confirm messages: []
    assert_equal [ waiting ], inbox["speeches"].pluck("id")
  end

  test "the sound goes away after 30 days, and an answer can be heard again" do
    freeze_time
    say_by_voice delivered: true, wave: "0f" * 32
    transcribe Attachment.sole.id, "Regar as plantas"
    id = write("Pronto")
    give_voice id
    travel 30.days
    DeleteOldFilesJob.perform_now
    assert_empty stored
    his, spoken = shown.map { |message| message["attachments"].sole }
    assert_equal [ false, "Regar as plantas", 6, "0f" * 32 ], his.values_at("original", "transcript", "seconds", "wave")
    assert_not spoken["original"]

    listen id
    assert_equal "asked", Message.find(id).speech
    give_voice id
    file = shown.last["attachments"].sole
    assert file["original"]
    assert_not_equal spoken["id"], file["id"]
    # It is new, although the message is old.
    travel 29.days
    DeleteOldFilesJob.perform_now
    assert_equal 1, stored.size
    travel 1.day
    DeleteOldFilesJob.perform_now
    assert_empty stored
  end

  test "a voice isn't news: nothing notifies, and what comes after is told as before" do
    id = write("Pronto", quiet: true)
    before = Message.find(id).attributes.slice("updated_at", "sent_at", "quiet")
    clear_enqueued_jobs
    travel 10.seconds
    assert_no_enqueued_jobs do
      listen id
      confirm speeches: [ id ]
      give_voice id
    end
    assert_equal before, Message.find(id).attributes.slice("updated_at", "sent_at", "quiet")
    assert_nil @channel.reload.settled_message_id&.nonzero?
    # What was quiet has no file, so this one is the news.
    write "", attachments: [ send_file ]
    assert_not Message.last.quiet

    photos = write("Prontas", attachments: [ send_file(photo(40, 30)) ])
    give_voice photos
    assert_equal photos, write("", attachments: [ send_file(photo(40, 30)) ])
    assert_equal %w[ photo voice photo ], Message.find(photos).attachments.map(&:kind)
  end

  test "the log has none of what was said" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    say_by_voice
    transcribe Attachment.sole.id, "Segredo meu"
    id = write("Segredo dele")
    listen id
    inbox
    give_voice id
    assert_includes log.string, "/transcript"
    assert_not_includes log.string, "Segredo"
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def record(content = SAFARI, seconds: 6, wave: nil, **options)
      upload(content, name: "voz", type: "audio/mp4", headers: OWNER.merge("X-Voice-Seconds" => seconds.to_s, "X-Voice-Wave" => wave).compact, **options)
    end

    def say(text, attachments: [])
      post "/api/v1/channels/#{@channel.id}/messages", params: { text:, key: SecureRandom.uuid, attachments: }, headers: OWNER, as: :json
    end

    def say_by_voice(delivered: false, **options)
      say "", attachments: [ record(**options) ]
      assert_response :created
      confirm messages: [ Message.last.id ] if delivered
    end

    def start_by_voice
      post "/api/v1/channels", params: { kind: "temporary", message: { text: "", key: SecureRandom.uuid, attachments: [ record ] } }, headers: OWNER, as: :json
      assert_response :created
      Channel.last
    end

    def inbox
      get "/api/v1/assistant/inbox", headers: @token
      response.parsed_body
    end

    def confirm(**taken) = put("/api/v1/assistant/inbox", params: taken, headers: @token, as: :json)
    def transcribe(id, text) = put("/api/v1/assistant/attachments/#{id}/transcript", params: { text: }, headers: @token, as: :json)
    def speak(id, **outcome) = put("/api/v1/assistant/messages/#{id}/speech", params: outcome, headers: @token, as: :json)

    def working(working, **more)
      patch "/api/v1/assistant/channels/notas", params: { working:, **more }, headers: @token, as: :json
      assert_response :no_content
    end

    def send_voice(wave: nil)
      upload(AUDIO, name: "resposta.mp3", path: "/api/v1/assistant/attachments", headers: @token.merge("X-Voice-Seconds" => "6", "X-Voice-Wave" => wave).compact)
    end

    def give_voice(id)
      speak id, attachment: send_voice
      assert_response :no_content
    end

    def listen(id, headers: OWNER) = post("/api/v1/messages/#{id}/speech", headers:)

    def send_file(content = PDF) = upload(content, path: "/api/v1/assistant/attachments", headers: @token)

    def write(text, **more)
      post "/api/v1/assistant/messages", params: { channel: "notas", text:, **more }, headers: @token, as: :json
      assert_response :created
      response.parsed_body["id"]
    end

    def shown
      get "/api/v1/changes"
      response.parsed_body["collections"]["messages"]["saved"]
    end

    def refusal = [ response.status, response.parsed_body["error"] ]
    def stored = Rails.configuration.x.files_path.glob("**/*").select(&:file?)
end
