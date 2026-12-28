# Made-up files for the conversations. They are deleted after each test.
module FileHelper
  PDF = "%PDF-1.4\n%made up\n%%EOF\n".b.freeze
  VIDEO = "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom".b.freeze
  AUDIO = "ID3\x04\x00\x00\x00\x00\x00\x00made up".b.freeze

  def self.included(tests)
    tests.teardown { FileUtils.rm_rf(Rails.configuration.x.files_path) }
  end

  def photo(width = 1600, height = 1200, format: "jpeg")
    IO.popen([ "magick", "-size", "#{width}x#{height}", "gradient:red-blue", "#{format}:-" ], "rb", &:read)
  end

  # What a camera adds: where it was, in a place that doesn't exist, and that it
  # was held upright.
  def with_location(jpeg)
    entry = ->(tag, type, count, value) { [ tag, type, count ].pack("vvV") + value.ljust(4, "\0") }
    degrees = ->(*parts) { parts.flat_map { |part| [ part, 1 ] }.pack("V*") }
    main = [ 2 ].pack("v") + entry.(0x0112, 3, 1, [ 6 ].pack("v")) + entry.(0x8825, 4, 1, [ 38 ].pack("V")) + [ 0 ].pack("V")
    place = [ 4 ].pack("v") + entry.(1, 2, 2, "S") + entry.(2, 5, 3, [ 92 ].pack("V")) + entry.(3, 2, 2, "W") + entry.(4, 5, 3, [ 116 ].pack("V")) + [ 0 ].pack("V")
    exif = "Exif\0\0".b + "II*\0".b + [ 8 ].pack("V") + main + place + degrees.(12, 34, 56) + degrees.(65, 43, 21)
    jpeg.byteslice(0, 2) + "\xFF\xE1".b + [ exif.bytesize + 2 ].pack("n") + exif + jpeg.byteslice(2..)
  end

  def location_in(content)
    Open3.capture3("magick", "identify", "-format", "%[EXIF:GPSLatitude]", "-", stdin_data: content, binmode: true).first
  end

  # Sends a file the way a device does, and returns its key.
  def upload(content = PDF, name: "relatório.pdf", type: "application/pdf", key: SecureRandom.uuid, path: "/api/v1/attachments", headers: ActionDispatch::IntegrationTest::OWNER)
    put "#{path}/#{key}", params: content, headers: headers.merge("Content-Type" => type, "X-File-Name" => ERB::Util.url_encode(name)).compact
    key
  end
end
