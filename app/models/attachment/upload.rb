require "marcel"
require "open3"

# Writes a file to the disk as it arrives, under another name until it is
# complete, and finds out what it is.
class Attachment::Upload
  PIECE = 1.megabyte
  # What has to be left on the disk, which isn't only for Lifeboard.
  SPARE = 2.gigabytes
  LONGEST_NAME = 200
  # What a recording looks like, because the container is the same with or without
  # images. The ones of Safari are taken for QuickTime.
  RECORDINGS = { "video/mp4" => "audio/mp4", "video/quicktime" => "audio/mp4", "video/webm" => "audio/webm" }.freeze
  # JPEG can be opened at a fraction of its size, much faster and with less memory.
  HINT = [ "-define", "jpeg:size=#{2 * Image::WIDTH}x#{2 * Image::WIDTH}" ].freeze

  def self.free
    Open3.capture2("df", "-Pk", Rails.configuration.x.files_path.to_s).first[/(\d+)\s+\d+%/, 1].to_i.kilobytes
  end

  # The size is what was declared, or nothing. Only a voice has seconds. A bad wave
  # is left out, because a drawing isn't worth losing what he said.
  def initialize(key:, name:, body:, size:, seconds: nil, wave: nil)
    @attachment = Attachment.new(device_key: key, name: clean(name), seconds:, wave: (wave if seconds && wave&.match?(Attachment::WAVE)))
    @body = body
    @size = size
  end

  def save
    refuse "invalid" unless @attachment.device_key.match?(Attachment::KEY)
    refuse "invalid" if voice? && !Attachment::VOICE.cover?(@attachment.seconds)
    refuse "too_large" if @size.to_i > Attachment::LARGEST
    @attachment.original.dirname.mkpath
    refuse "no_space" if self.class.free - (@size || Attachment::LARGEST) < SPARE

    @attachment.bytes = write
    @attachment.content_type = voice? ? recording_type : type
    @attachment.kind = kind
    @attachment.tap(&:save!)
  rescue ActiveRecord::RecordNotUnique
    # The same file, sent twice at the same time.
    Attachment.find_by!(device_key: @attachment.device_key)
  end

  private
    def refuse(code) = raise(Attachment::Refused, code)
    def voice? = !@attachment.seconds.nil?

    def kind
      return "voice" if voice?

      make_small_copy ? "photo" : @attachment.content_type[/\A(video|audio)(?=\/)/] || "file"
    end

    def write
      partial = @attachment.original.sub_ext(".#{SecureRandom.hex(4)}.partial")
      written, piece = 0, "".b
      partial.open(File::WRONLY | File::CREAT | File::EXCL, 0o600) do |file|
        file.binmode
        while @body.read(PIECE, piece)
          written += piece.bytesize
          refuse(@size ? "invalid" : "too_large") if written > (@size || Attachment::LARGEST)
          file.write(piece)
        end
      end
      refuse "invalid" if written.zero? || (@size && written != @size)
      partial.rename(@attachment.original)
      written
    ensure
      FileUtils.rm_f(partial)
    end

    # The name only helps with what has no mark in the content, such as text, and
    # never to say that a file is safe to open.
    def type
      found = Marcel::MimeType.for(@attachment.original)
      return found if Attachment.opens?(found)

      named = Marcel::MimeType.for(@attachment.original, name: @attachment.name)
      Attachment.opens?(named) ? found : named
    end

    def recording_type
      found = Marcel::MimeType.for(@attachment.original)
      type = RECORDINGS.fetch(found, found)
      return type if type.start_with?("audio/")

      FileUtils.rm_f(@attachment.original)
      refuse "invalid"
    end

    def make_small_copy
      format = Attachment::PHOTOS[@attachment.content_type] or return
      # The content of a key never changes, so neither does this name.
      @attachment.digest = Digest::SHA256.hexdigest(@attachment.device_key).first(32)
      size = Image.convert(*HINT, "#{format}:#{@attachment.original}[0]", to: @attachment.small_copy)
      @attachment.width, @attachment.height = size
      @attachment.digest = nil unless size
      size
    end

    def clean(name)
      name = File.basename(name.to_s.scrub("").unicode_normalize(:nfc).delete("\0")).gsub(/[\p{Cc}\p{Cf}]/, "").strip
      name.truncate_bytes(LONGEST_NAME, omission: File.extname(name).truncate_bytes(20, omission: "")).presence || "arquivo"
    end
end
