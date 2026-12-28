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
    assert_equal [ { "id" => ids[0], "name" => "IMG_1301.jpeg", "type" => "image/jpeg", "bytes" => original.bytesize }, { "id" => ids[1], "name" => "relatório.pdf", "type" => "application/pdf", "bytes" => PDF.bytesize } ], message["attachments"]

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
    def write(**message) = post("/api/v1/assistant/messages", params: { channel: "notas", **message }, headers: @token, as: :json)
end
