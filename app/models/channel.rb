# A conversation with the assistant about one subject, or a temporary one. See
# docs/decisions/0029-temporary-conversations.md and 0030-channels-from-the-screen.md
class Channel < ApplicationRecord
  include Synced

  # The main one can't be deleted.
  class Main < StandardError; end

  KINDS = %w[ channel temporary ].freeze
  # What the assistant can be doing that is worth telling. Anything else is only work.
  DOING = %w[ searching retrying ].freeze
  # How what arrives by itself is told. An answer to him always has sound.
  ALERTS = %w[ sound silent none ].freeze
  LONGEST_NAME = 60
  LONGEST_INSTRUCTIONS = 4000
  # The key of the channel that gets what he captures.
  CAPTURES = "notas"
  # A temporary conversation that starts with a voice, until it is understood.
  UNHEARD = "Áudio"
  # How long a temporary conversation stays after its last message.
  LASTS = 7.days
  # The assistant says that it is working a moment after it takes a message.
  STARTS = 3.seconds

  has_many :messages, dependent: :destroy
  has_many :jobs, dependent: :destroy

  normalizes :name, with: ->(name) { name.squish }
  normalizes :instructions, with: ->(text) { text.strip.presence }

  validates :key, format: { with: /\A[a-z0-9-]+\z/ }, uniqueness: { message: "was already used, maybe by a deleted channel" }
  validates :name, presence: true
  # The ones from before this limit can still work.
  validates :name, length: { maximum: LONGEST_NAME }, if: :name_changed?
  validates :kind, inclusion: { in: KINDS }
  validates :doing, inclusion: { in: DOING }, allow_nil: true
  validates :alert, inclusion: { in: ALERTS }
  validates :instructions, length: { maximum: LONGEST_INSTRUCTIONS }
  validates :instructions, absence: true, if: :temporary?

  before_save { self.doing = nil unless working }
  # What the assistant does in a deleted channel shows in the main one.
  after_save(if: :deleted_at) { Change.record(receiver) if saved_change_to_working? }
  before_create { self.position ||= Channel.maximum(:position).to_i + 1 }

  scope :kept, -> { where(deleted_at: nil) }
  scope :lasting, -> { kept.where(kind: "channel") }
  scope :unused, -> { kept.where(kind: "temporary", working: false).where.not(id: Message.where("sent_at > ?", LASTS.ago).select(:channel_id)) }
  # The assistant still has its own copy of these.
  scope :to_forget, -> { where.not(deleted_at: nil).where(forgotten_at: nil).order(:id) }
  scope :for_devices, -> { kept }

  class << self
    # The first one can't be deleted, and gets what comes to a channel that was.
    def main = lasting.order(:position, :id).first

    # The one that the assistant means. What it still sends to a deleted channel is for the
    # main one, and to a deleted temporary conversation, for nobody.
    def addressed(key) = kept.or(where(kind: "channel")).find_by!(key:)

    def for_captures = lasting.find_by(key: CAPTURES) || main || raise(ActiveRecord::RecordNotFound)

    # Never one that was deleted: its key isn't used again.
    def add(key, name) = kept.find_or_initialize_by(key:).tap { |channel| channel.update!(name:) }

    # The key of the device is remembered, so the same request sent again answers with
    # the same channel. Only one at a time gets here.
    def open(device_key, name: nil, **more)
      transaction do
        opened = Setting.find_or_initialize_by(name: "channel #{device_key}")
        next find(opened.value) if opened.persisted?

        create!(name:, key: free_key(name.to_s), **more).tap { |channel| opened.update!(value: channel.id) }
      end
    end

    def start_temporary(text, files) = create!(kind: "temporary", key: "temporary-#{SecureRandom.hex(6)}", name: name_from(text, files.first))

    # He can write in one until the moment it is deleted.
    def delete_unused = unused.ids.each { |id| transaction { unused.find_by(id:)&.remove } }

    # The beginning of what he said, or what he sent.
    def name_from(text, file = nil)
      Preview.of(text, cover: " ", longest: LONGEST_NAME).presence ||
        case file&.kind
        when nil then "Conversa temporária"
        when "voice" then UNHEARD
        when "photo" then "Foto"
        else file.name.truncate(LONGEST_NAME, omission: "…")
        end
    end

    private
      # Automations are pointed at the key, so it can be read, and never changes.
      def free_key(name)
        base = name.tr("_", " ").parameterize.presence || "canal"
        [ base ].chain((2..).lazy.map { |number| "#{base}-#{number}" }).find { |key| !exists?(key:) }
      end
  end

  def temporary? = kind == "temporary"
  def main? = self == Channel.main

  # The voice that started a temporary conversation was understood. The name can already be his.
  def rename_after(voice)
    update!(name: Channel.name_from(voice.transcript, voice)) if temporary? && name == UNHEARD && messages.order(:id).first == voice.message
  end

  # Whether the name of a temporary conversation is still the beginning of its first message.
  def untitled?
    return false unless temporary? && (first = messages.order(:id).first)

    name == Channel.name_from(first.voice ? first.voice.transcript.to_s : first.text, first.attachments.first)
  end

  # The assistant says what it is about. A name that he gave stays.
  def entitle(title)
    title = Preview.of(title, longest: LONGEST_NAME)
    update!(name: title) if title.present? && untitled?
  end

  # This can arrive after the end of the turn, and then it doesn't matter anymore.
  def show(doing) = (update!(doing:) if working)

  def receiver = deleted_at ? Channel.main : self

  # Whether a message now could interrupt the assistant. What it says ends the doubt.
  def taken?
    return true if working

    taken_at = messages.where(author: "owner", state: "delivered", updated_at: STARTS.ago..).maximum(:updated_at)
    taken_at.present? && !messages.exists?(author: "assistant", updated_at: taken_at..)
  end

  # Whether there is more to come here.
  def busy? = working || (main? && Channel.where.not(deleted_at: nil).exists?(working: true))

  # Its messages, their files and its jobs go away at once, and what the assistant is doing there
  # stops. Of the channel itself only the key stays, for what may still come to it.
  def remove
    raise Main if main?

    transaction do
      # Without anything to stop, the assistant would say so in the main channel.
      self.stop_requested_at = Time.current if taken?
      messages.includes(:attachments, questions: :options).destroy_all
      jobs.destroy_all
      update!(deleted_at: Time.current, name: key.first(LONGEST_NAME), instructions: nil, working: false)
    end
  end

  # The assistant doesn't have it anymore. Nothing is sent to a temporary conversation
  # from somewhere else, so its key isn't needed.
  def forget = temporary? ? destroy! : update!(forgotten_at: Time.current, stop_requested_at: nil, working: false)

  # He saw this message of the assistant to the end, or was told about it, and so
  # everything before it. False if that was already known.
  def settle(message_id) = Channel.where(id:, settled_message_id: ...message_id).update_all(settled_message_id: message_id) == 1

  # A turn ended with this message, so what he said before it has its answer.
  def answer_with(message_id) = Channel.where(id:, answered_message_id: ...message_id).update_all(answered_message_id: message_id)

  # Notifications are for every device and aren't part of their copy, so there is no change
  # to record. The web version only knows if there are any.
  def notify_with(alert)
    self.alert = alert
    validate!
    update_columns(alert:, notifies: alert != "none")
  end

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

  def to_device = { id:, name:, position:, read_at: read_at&.iso8601(3), working: busy?, doing:, kind:, instructions:, main: main? }
end
