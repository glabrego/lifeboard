# The spoken version of an answer. Lifeboard says what is spoken, and the assistant
# makes it. See docs/decisions/0028-voice-messages.md
module Message::Spoken
  extend ActiveSupport::Concern

  # In characters that he reads. The first ones take about a minute.
  MOST_BY_ITSELF = 1_200
  MOST = 10_000

  included do
    scope :to_speak, -> { where(speech: "asked").order(:id) }
  end

  def voice = attachments.find(&:voice?)

  # Without what is covered, which is never spoken.
  def text_to_speak = Preview.cover(text, " ")

  def can_be_spoken?(most = MOST)
    author == "assistant" && state == "done" && questions.empty? && Preview.words(text_to_speak).size.between?(1, most)
  end

  # Again after a failure, or when the last one was already deleted.
  def ask_for_speech
    with_lock { change_speech("asked") unless %w[ asked making ].include?(speech) || voice&.original? }
  end

  def start_speech = with_lock { change_speech("making") if speech == "asked" }

  # Not when he asked again meanwhile, because the assistant doesn't have that yet.
  def fail_speech = with_lock { change_speech("failed") if speech == "making" }

  # The voice arrived. It takes the place of one that was deleted.
  def take_voice(key)
    with_lock do
      # The same one again, because the answer was lost.
      next if voice&.device_key == key

      arrived = Attachment.unsent.find_by(device_key: key, kind: "voice") or raise Attachment::Refused, "missing_attachment"
      position = voice&.position || attachments.size + 1
      voice&.destroy!
      arrived.update!(message: self, position:)
      change_speech(nil)
    end
  end

  private
    # When the assistant last wrote says if something is new for him, so it can't
    # change with this.
    def change_speech(speech)
      update_columns(speech:)
      Change.record(self)
    end
end
