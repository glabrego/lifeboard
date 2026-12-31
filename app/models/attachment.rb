# A photo, file or voice of a message. The original is kept for some time, and the
# smaller copy of a photo stays. Both are in a folder of their own, because
# neither can be made again from the vault.
# See docs/decisions/0026-files-in-conversations.md and 0028-voice-messages.md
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
  # Seconds of something that was recorded or spoken.
  VOICE = 1..600
  # How loud it is in 64 equal parts of its time, from "0" to "f".
  WAVE = /\A[0-9a-f]{64}\z/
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
  # What he said.
  scope :recorded, -> { where(kind: "voice").joins(:message).where(messages: { author: "owner" }) }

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
      # A voice can be newer than its message, when he asks to hear an old one.
      with_original.joins(:message).where(created_at: ..KEPT.ago, messages: { sent_at: ..KEPT.ago }).find_each(&:delete_original)
      delete_strays("originals", with_original.pluck(:device_key))
      delete_strays("small", pluck(:digest))
      delete_strays("shots", JobShot.pluck(:digest))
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
  def original? = original_deleted_at.nil?
  def voice? = kind == "voice"

  # Takes back a file that wasn't sent. False if it was, maybe a moment ago.
  def discard = with_lock { message_id.nil? && destroy! }

  # What was understood of a voice, or nothing.
  def transcribe(text)
    transaction do
      update!(transcript: text.to_s.strip.first(Message::LONGEST))
      next unless saved_changes?

      Change.record(message)
      message.channel.rename_after(self)
    end
  end

  def delete_original
    transaction do
      update!(original_deleted_at: Time.current)
      # Files are sent to the devices with their message.
      Change.record(message)
    end
    FileUtils.rm_f(original)
  end

  def to_device = { id:, kind:, name:, type: content_type, bytes:, digest:, width:, height:, seconds:, wave:, transcript:, original: original? }
end
