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
  KEPT = 30.days
  # After this, a file that isn't in a message was forgotten.
  WAITS = 1.day
  KEY = /\A[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/
  # The photos that have a smaller copy, and the format given to ImageMagick, so
  # that it never guesses one that can do more than draw.
  PHOTOS = {
    "image/jpeg" => "jpeg", "image/png" => "png", "image/gif" => "gif", "image/webp" => "webp",
    "image/heic" => "heic", "image/heif" => "heic", "image/avif" => "avif"
  }.freeze

  belongs_to :message, optional: true

  scope :unsent, -> { where(message_id: nil) }
  scope :with_original, -> { where(original_deleted_at: nil) }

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

    # Can run at any time, and again after a failure.
    def clean_up
      unsent.where(created_at: ..WAITS.ago).find_each(&:discard)
      with_original.joins(:message).where(messages: { sent_at: ..KEPT.ago }).find_each(&:delete_original)
      delete_strays("originals", with_original.pluck(:device_key))
      delete_strays("small", pluck(:digest))
    end

    def folder(name) = Rails.configuration.x.files_path.join(name)

    private
      # Left by something that stopped in the middle. What is new may still be
      # arriving, and have no record yet.
      def delete_strays(name, known)
        known = known.to_set
        folder(name).glob("*").each do |file|
          file.delete if file.mtime < WAITS.ago && !known.include?(file.basename(".webp").to_s)
        end
      end
  end

  def original = self.class.folder("originals").join(device_key)
  def small_copy = (self.class.folder("small").join("#{digest}.webp") if digest)
  def small_content = (small_copy.binread if small_copy&.file?)
  def opens? = self.class.opens?(content_type)

  # Takes back a file that wasn't sent. False if it was, maybe a moment ago.
  def discard = with_lock { message_id.nil? && destroy! }

  def delete_original
    transaction do
      update!(original_deleted_at: Time.current)
      # Files are sent to the devices with their message.
      Change.record(message)
    end
    FileUtils.rm_f(original)
  end

  def to_device = { id:, kind:, name:, type: content_type, bytes:, digest:, width:, height:, original: original_deleted_at.nil? }
end
