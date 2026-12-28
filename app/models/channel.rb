# A conversation with the assistant about one subject.
class Channel < ApplicationRecord
  include Synced

  has_many :messages, dependent: :destroy

  validates :key, format: { with: /\A[a-z0-9-]+\z/ }
  validates :name, presence: true

  scope :for_devices, -> { all }

  def self.add(key, name)
    find_or_initialize_by(key:).tap { |channel| channel.update!(name:, position: channel.position || maximum(:position).to_i + 1) }
  end

  # He saw this message of the assistant to the end, or was told about it, and so
  # everything before it. False if that was already known.
  def settle(message_id) = Channel.where(id:, settled_message_id: ...message_id).update_all(settled_message_id: message_id) == 1

  # A turn has ended. What he said is answered by voice, if that doesn't take long.
  def speak_answer
    said = messages.where(author: "owner").order(:id).last
    # One that is still waiting comes in another turn.
    return unless said&.voice && said.state == "delivered" && stop_requested_at.nil?

    after = messages.where(id: said.id..)
    return if after.exists?(state: "writing")

    # Files come after the text, each one by itself.
    answer = after.worth_telling.includes(:questions, :attachments).reverse.find { |message| message.text.present? || message.questions.any? }
    answer.ask_for_speech if answer&.can_be_spoken?(Message::MOST_BY_ITSELF) && answer.speech.nil? && answer.voice.nil?
  end

  def to_device = { id:, name:, position:, read_at: read_at&.iso8601(3), working: }
end
