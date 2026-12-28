require "test_helper"
require_relative "../support/file_helper"

class AttachmentsTest < ActionDispatch::IntegrationTest
  include FileHelper

  setup { @channel = Channel.add("notas", "Notas") }

  test "a photo has a small copy for the screen, and the original isn't touched" do
    original = with_location(photo)
    assert_equal "12/1,34/1,56/1", location_in(original).delete(" ")
    upload original, name: "IMG_1301.jpeg", type: "image/jpeg"
    assert_response :created
    shown = response.parsed_body
    # It was held upright.
    assert_equal({ "kind" => "photo", "name" => "IMG_1301.jpeg", "type" => "image/jpeg", "bytes" => original.bytesize, "width" => 960, "height" => 1280, "seconds" => nil, "wave" => nil, "transcript" => nil, "original" => true },
      shown.except("id", "digest"))

    get "/api/v1/images/#{shown["digest"]}.webp"
    assert_equal [ 200, "image/webp" ], [ response.status, response.media_type ]
    assert_includes response.headers["cache-control"], "immutable"
    assert_equal "", location_in(response.body)

    assert_equal original, original_of(shown["id"])
  end

  test "nobody else on the machine can read the files" do
    upload photo
    files = Rails.configuration.x.files_path.glob("**/*").select(&:file?)
    assert_equal 2, files.size
    files.each { |file| assert_equal "600", file.stat.mode.to_s(8).last(3), file.to_s }
  end

  test "sending a file again after a lost answer doesn't store it twice" do
    key = upload(photo)
    first = response.parsed_body
    upload photo, key: key
    assert_response :ok
    assert_equal first, response.parsed_body
    assert_equal 1, Attachment.count
  end

  test "a message has its files in the order they were sent, with or without text" do
    second, first = upload(name: "b.pdf"), upload(name: "a.pdf")
    assert_empty messages
    say "", attachments: [ first, second ]
    assert_response :created
    say "Sem nada", attachments: []
    assert_equal [ %w[ a.pdf b.pdf ], [] ], messages.map { |message| message["attachments"].pluck("name") }
    assert_equal [ "", "Sem nada" ], messages.pluck("text")
  end

  test "sending the message again doesn't look for the files again" do
    files, key = [ upload ], SecureRandom.uuid
    2.times do
      say "", attachments: files, key: key
      assert_response :created
    end
    assert_equal 1, Message.count
  end

  test "nothing is sent when a file is missing, belongs to another message, or there are too many" do
    sent = upload
    say "Oi", attachments: [ sent ]
    [ [ [ upload, SecureRandom.uuid ], "missing_attachment" ], [ [ sent ], "missing_attachment" ], [ Array.new(11) { SecureRandom.uuid }, "invalid" ] ].each do |files, error|
      say "Olha", attachments: files
      assert_equal [ 422, { "error" => error } ], [ response.status, response.parsed_body ]
    end
    say "", attachments: []
    assert_response :unprocessable_content
    assert_equal [ "Oi" ], Message.pluck(:text)
    assert_equal 1, Attachment.where(message: nil).count
  end

  test "the content says what a file is, not its name or what was declared" do
    {
      photo(40, 30) => %w[ photo image/jpeg ], photo(40, 30, format: "png") => %w[ photo image/png ], photo(40, 30, format: "webp") => %w[ photo image/webp ],
      photo(40, 30, format: "gif") => %w[ photo image/gif ], VIDEO => %w[ video video/mp4 ], AUDIO => %w[ audio audio/mpeg ], PDF => %w[ file application/pdf ],
      "<html><script>alert(1)</script></html>" => %w[ file text/html ], "<svg xmlns='http://www.w3.org/2000/svg'/>" => %w[ file image/svg+xml ],
      "Nada de mais" => %w[ file application/octet-stream ]
    }.each do |content, expected|
      upload content, name: "foto.jpg", type: "image/jpeg"
      assert_equal expected, response.parsed_body.values_at("kind", "type")
    end
    # Text has no mark of its own, so there the name helps.
    upload "a,b", name: "gastos.csv", type: nil
    assert_equal %w[ file text/csv ], response.parsed_body.values_at("kind", "type")
  end

  test "the body is never read as parameters" do
    { "application/json" => "{ not json", "application/x-www-form-urlencoded" => "key=outra&%", "multipart/form-data; boundary=a" => "--a\r\nmade up" }.each do |type, content|
      upload content, name: "dados", type: type
      assert_response :created
      assert_equal content, original_of(response.parsed_body["id"])
    end
  end

  test "what isn't really a photo, or is too big to open, is only a file" do
    bomb = photo(16, 16, format: "png")
    bomb[16, 8] = [ 60_000, 60_000 ].pack("NN")
    bomb[29, 4] = [ Zlib.crc32(bomb[12, 17]) ].pack("N")
    [ "\xFF\xD8\xFFmade up".b, "GIF89a push graphic-context".b, "\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic".b, bomb ].each do |content|
      upload content, name: "foto.jpg", type: "image/jpeg"
      assert_response :created
      assert_equal [ "file", nil, nil ], response.parsed_body.values_at("kind", "digest", "width")
    end
  end

  test "the largest photo of a phone has a small copy" do
    upload photo(8064, 6048), type: "image/jpeg"
    assert_equal [ "photo", 960, 720 ], response.parsed_body.values_at("kind", "width", "height")
  end

  test "refuses what is empty, without a good key, or too large" do
    upload ""
    assert_equal [ 422, "invalid" ], refusal
    [ "nada", "%2E%2E", SecureRandom.uuid.upcase, "#{SecureRandom.uuid}%0A" ].each do |key|
      upload key: key
      assert_equal [ 422, "invalid" ], refusal, key
    end
    put "/api/v1/attachments/#{SecureRandom.uuid}", params: PDF, headers: OWNER, env: { "CONTENT_LENGTH" => (Attachment::LARGEST + 1).to_s }
    assert_equal [ 413, "too_large" ], refusal
    assert_empty Attachment.all
    assert_empty stored
  end

  test "stops writing when there is more than what was said, and at the limit" do
    { nil => "too_large", 5 => "invalid" }.each do |size, error|
      refused = assert_raises(Attachment::Refused) { File.open("/dev/zero") { |body| Attachment::Upload.new(key: SecureRandom.uuid, name: "a", body:, size:).save } }
      assert_equal error, refused.code
    end
    refused = assert_raises(Attachment::Refused) { Attachment::Upload.new(key: SecureRandom.uuid, name: "a", body: StringIO.new("abc"), size: 5).save }
    assert_equal "invalid", refused.code
    assert_empty stored
  end

  test "refuses a file that would leave the disk full" do
    upload
    free = Attachment::Upload.method(:free)
    assert_operator free.call, :>, 0
    Attachment::Upload.define_singleton_method(:free) { Attachment::Upload::SPARE + 10 }
    upload "0123456789"
    assert_response :created
    upload "0123456789a"
    assert_equal [ 507, "no_space" ], refusal
  ensure
    Attachment::Upload.define_singleton_method(:free, free)
  end

  test "only opens what is safe, and downloads the rest" do
    { photo(40, 30) => "inline", PDF => "inline", VIDEO => "inline", AUDIO => "inline", "<html></html>" => "attachment", "<svg/>" => "attachment", "Oi" => "attachment" }.each do |content, disposition|
      upload content, name: "arquivo"
      get "/api/v1/attachments/#{response.parsed_body["id"]}/original", headers: OWNER
      assert_equal disposition, response.headers["content-disposition"].split(";").first
      assert_equal "nosniff", response.headers["x-content-type-options"]
      assert_includes response.headers["content-security-policy"], "default-src 'none'"
      assert_includes response.headers["cache-control"], "no-store"
    end
    get "/api/v1/attachments/#{Attachment.first.id}/original?download=1", headers: OWNER
    assert_match(/\Aattachment;/, response.headers["content-disposition"])
  end

  test "keeps the name, without what isn't part of a name" do
    {
      "Relatório \"final\" 100%.pdf" => "Relatório \"final\" 100%.pdf", "../../etc/a\r\nb.pdf" => "ab.pdf", "" => "arquivo",
      "#{"é" * 300}.pdf" => "#{"é" * 98}.pdf", "relato\u0301rio.pdf" => "relatório.pdf", "foto\u202Efdp.exe" => "fotofdp.exe"
    }.each do |name, kept|
      upload name: name
      assert_equal kept, response.parsed_body["name"]
    end
    [ "%", "%FF.pdf" ].each do |name|
      put "/api/v1/attachments/#{SecureRandom.uuid}", params: PDF, headers: OWNER.merge("X-File-Name" => name)
      assert_response :created
    end

    get "/api/v1/attachments/#{Attachment.first.id}/original", headers: OWNER
    assert_includes response.headers["content-disposition"], "filename*=UTF-8''Relat%C3%B3rio%20%22final%22%20100%25.pdf"
  end

  test "sends only the part of a video that was asked, as Safari needs" do
    upload VIDEO + "0123456789", name: "video.mp4"
    path = "/api/v1/attachments/#{response.parsed_body["id"]}/original"
    size = VIDEO.bytesize + 10
    get path, headers: OWNER.merge("Range" => "bytes=0-1")
    assert_equal [ 206, "bytes 0-1/#{size}", "\x00\x00".b, "video/mp4" ], [ response.status, response.headers["content-range"], response.body.b, response.media_type ]
    get path, headers: OWNER.merge("Range" => "bytes=-4")
    assert_equal "6789", response.body
    get path, headers: OWNER.merge("Range" => "bytes=1000-")
    assert_response :range_not_satisfiable
    get path, headers: OWNER
    assert_equal [ 200, "bytes", size.to_s ], [ response.status, response.headers["accept-ranges"], response.headers["content-length"] ]
  end

  test "a file that could be compressed is sent as it is" do
    upload "{\"a\": 1}", name: "dados.json"
    assert_equal "application/json", response.parsed_body["type"]
    get "/api/v1/attachments/#{response.parsed_body["id"]}/original", headers: OWNER.merge("Accept-Encoding" => "gzip", "Range" => "bytes=0-3")
    assert_equal [ "{\"a\"", nil ], [ response.body, response.headers["content-encoding"] ]
  end

  test "a file can be removed until it is sent" do
    key = upload(photo)
    2.times do
      delete "/api/v1/attachments/#{key}", headers: OWNER
      assert_response :no_content
    end
    assert_empty stored

    key = upload
    say "Olha", attachments: [ key ]
    delete "/api/v1/attachments/#{key}", headers: OWNER
    assert_equal [ 409, "sent" ], refusal
    assert_equal PDF, original_of(messages.sole["attachments"].sole["id"])
  end

  test "deleting a message deletes its files" do
    say "Olha", attachments: [ upload(photo), upload ]
    Message.sole.destroy!
    assert_empty Attachment.all
    assert_empty stored
  end

  test "the images of the log don't take the small copies with them" do
    upload photo
    digest = response.parsed_body["digest"]
    Image.delete_unused
    get "/api/v1/images/#{digest}.webp"
    assert_response :success
  end

  test "a file that is gone from the disk isn't found" do
    upload
    FileUtils.rm_rf(Rails.configuration.x.files_path)
    get "/api/v1/attachments/#{Attachment.sole.id}/original", headers: OWNER
    assert_response :not_found
    get "/api/v1/attachments/0/original", headers: OWNER
    assert_response :not_found
  end

  test "nobody else can see, send or remove a file" do
    key = upload
    path = "/api/v1/attachments/#{key}"
    stranger = OWNER.merge("Tailscale-User-Login" => "outra@example.com")
    [ [ :put, path, stranger ], [ :put, path, OWNER.except("X-Lifeboard") ], [ :delete, path, stranger ], [ :delete, path, OWNER.except("X-Lifeboard") ],
      [ :get, "/api/v1/attachments/#{Attachment.sole.id}/original", stranger ] ].each do |method, address, headers|
      public_send(method, address, headers:)
      assert_response :forbidden, "#{method} #{address}"
    end
    assert_equal 1, Attachment.count
  end

  test "the log has no name of a file" do
    log = StringIO.new
    logger = ActiveSupport::Logger.new(log)
    Rails.logger.broadcast_to(logger)
    say "Olha", attachments: [ upload("\xFF\xD8\xFFmade up".b, name: "Segredo.jpg") ]
    get "/api/v1/attachments/#{Attachment.sole.id}/original", headers: OWNER
    assert_includes log.string, "Image not converted"
    assert_not_includes log.string, "Segredo"
  ensure
    Rails.logger.stop_broadcasting_to(logger)
  end

  private
    def say(text, attachments:, key: SecureRandom.uuid)
      post "/api/v1/channels/#{@channel.id}/messages", params: { text:, key:, attachments: }, headers: OWNER, as: :json
    end

    def messages
      get "/api/v1/changes"
      response.parsed_body["collections"]["messages"]["saved"]
    end

    def original_of(id)
      get "/api/v1/attachments/#{id}/original", headers: OWNER
      assert_response :success
      response.body.b
    end

    def refusal = [ response.status, response.parsed_body["error"] ]
    def stored = Rails.configuration.x.files_path.glob("**/*").select(&:file?)
end
