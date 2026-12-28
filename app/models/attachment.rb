# A photo or file of a message. The original is kept for some time, and the
# smaller copy of a photo stays. Both are in a folder of their own, because
# neither can be made again from the vault.
# See docs/decisions/0026-files-in-conversations.md
class Attachment < ApplicationRecord
  # The code is for the screen.
  class Refused < StandardError
    alias code message
  end

  LARGEST = 100.megabytes
  MOST = 10
  KEY = /\A[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/
  # The photos that have a smaller copy, and the format given to ImageMagick, so
  # that it never guesses one that can do more than draw.
  PHOTOS = {
    "image/jpeg" => "jpeg", "image/png" => "png", "image/gif" => "gif", "image/webp" => "webp",
    "image/heic" => "heic", "image/heif" => "heic", "image/avif" => "avif"
  }.freeze

  belongs_to :message, optional: true

  scope :unsent, -> { where(message_id: nil) }

  after_destroy_commit { [ original, small_copy ].compact.each { |file| FileUtils.rm_f(file) } }

  class << self
    # The files of a message that is about to be sent, in its order.
    def to_send(keys)
      keys = Array(keys).map(&:to_s).uniq
      raise Refused, "invalid" if keys.size > MOST

      found = unsent.where(device_key: keys).index_by(&:device_key)
      raise Refused, "missing_attachment" if found.size < keys.size

      keys.map.with_index(1) { |key, position| found[key].tap { |attachment| attachment.position = position } }
    end

    # What a browser can open without running anything.
    def opens?(type) = PHOTOS.key?(type) || type.start_with?("video/", "audio/") || type == "application/pdf"

    def folder(name) = Rails.configuration.x.files_path.join(name)
  end

  def original = self.class.folder("originals").join(device_key)
  def small_copy = (self.class.folder("small").join("#{digest}.webp") if digest)
  def small_content = (small_copy.binread if small_copy&.file?)
  def opens? = self.class.opens?(content_type)

  # Takes back a file that wasn't sent. False if it was, maybe a moment ago.
  def discard = with_lock { message_id.nil? && destroy! }

  def to_device = { id:, kind:, name:, type: content_type, bytes:, digest:, width:, height:, original: original_deleted_at.nil? }
end
