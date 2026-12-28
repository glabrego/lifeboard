require "test_helper"
require_relative "../support/file_helper"

# The files of the conversations as the assistant sees them.
class AssistantFilesTest < ActionDispatch::IntegrationTest
  include FileHelper

  setup do
    @channel = Channel.add("notas", "Notas")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
  end

  test "gets the original of what he sent, byte by byte" do
    original = with_location(photo)
    files = [ upload(original, name: "IMG_1301.jpeg"), upload ]
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "", key: "a", attachments: files }, headers: OWNER, as: :json
    assert_response :created

    get "/api/v1/assistant/inbox", headers: @token
    message = response.parsed_body["messages"].sole
    ids = Attachment.order(:position).ids
    assert_equal "", message["text"]
    assert_equal [ { "id" => ids[0], "kind" => "photo", "name" => "IMG_1301.jpeg", "type" => "image/jpeg", "bytes" => original.bytesize }, { "id" => ids[1], "kind" => "file", "name" => "relatório.pdf", "type" => "application/pdf", "bytes" => PDF.bytesize } ], message["attachments"]

    get "/api/v1/assistant/attachments/#{ids[0]}", headers: @token
    assert_response :success
    assert_equal original, response.body.b
    get "/api/v1/assistant/attachments/0", headers: @token
    assert_response :not_found
  end

  test "sends files with or without text" do
    key = send_file(photo(40, 30), name: "grafico.png")
    assert_response :created
    assert_equal "photo", response.parsed_body["kind"]
    send_file(photo(40, 30), name: "grafico.png", key:)
    assert_response :ok

    write text: "Aqui está", attachments: [ key ]
    assert_response :created
    write text: "", attachments: [ send_file ]
    assert_response :created
    get "/api/v1/changes"
    assert_equal [ [ "Aqui está", [ "grafico.png" ] ], [ "", [ "relatório.pdf" ] ] ],
      response.parsed_body["collections"]["messages"]["saved"].map { |message| [ message["text"], message["attachments"].pluck("name") ] }

    write text: "De novo", attachments: [ key ]
    assert_equal [ 422, { "error" => "missing_attachment" } ], [ response.status, response.parsed_body ]
    assert_equal 2, Message.count
  end

  test "photos that come one by one are a set, to be saved together" do
    write text: "Prontas para o Instagram."
    ids = 3.times.map { |i| write_photo "#{i}.jpg" }
    assert_equal 1, ids.uniq.size
    assert_equal [ [ "Prontas para o Instagram.", [] ], [ "", %w[ 0.jpg 1.jpg 2.jpg ] ] ], shown

    get "/api/v1/changes"
    cursor = response.parsed_body.slice("epoch", "cursor")
    write_photo "3.jpg"
    get "/api/v1/changes", params: { epoch: cursor["epoch"], since: cursor["cursor"] }
    assert_equal 4, response.parsed_body["collections"]["messages"]["saved"].sole["attachments"].size
  end

  test "a photo starts another set after something else, some time, or too many" do
    write_photo "a.jpg"
    write text: "Outra", attachments: [ send_photo("b.jpg") ]
    write_photo "c.jpg"
    write attachments: [ send_file ]
    write_photo "d.jpg"
    post "/api/v1/channels/#{@channel.id}/messages", params: { text: "Mais", key: "a" }, headers: OWNER, as: :json
    write_photo "e.jpg"
    travel 2.minutes
    10.times { |i| write_photo "#{i}.jpg" }
    write_photo "f.jpg"
    assert_equal [ %w[ a.jpg ], %w[ b.jpg c.jpg ], [ "relatório.pdf" ], %w[ d.jpg ], [], %w[ e.jpg ], (0..9).map { |i| "#{i}.jpg" }, %w[ f.jpg ] ], shown.map(&:last)
  end

  test "says why a file was refused" do
    send_file ""
    assert_equal [ 422, { "error" => "invalid" } ], [ response.status, response.parsed_body ]
  end

  test "only with its key" do
    [ {}, @token.merge("Tailscale-User-Login" => "dona@example.com") ].each do |headers|
      upload path: "/api/v1/assistant/attachments", headers: headers
      assert_response :forbidden
      upload
      get "/api/v1/assistant/attachments/#{Attachment.last.id}", headers: headers
      assert_response :forbidden
    end
  end

  private
    def send_file(content = PDF, **options) = upload(content, path: "/api/v1/assistant/attachments", headers: @token, **options)
    def send_photo(name) = send_file(photo(40, 30), name:)

    def write_photo(name)
      write text: "", attachments: [ send_photo(name) ]
      response.parsed_body["id"]
    end

    def shown = Message.order(:id).map { |message| [ message.text, message.attachments.map(&:name) ] }
    def write(**message) = post("/api/v1/assistant/messages", params: { channel: "notas", **message }, headers: @token, as: :json)
end
