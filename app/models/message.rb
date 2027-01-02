# What he or the assistant wrote in a channel. The text has Markdown.
class Message < ApplicationRecord
  include Synced
  include Spoken

  AUTHORS = %w[ owner assistant ].freeze
  # His wait until the assistant takes them. The assistant's grow while written.
  STATES = { "owner" => %w[ waiting delivered ], "assistant" => %w[ writing done ] }.freeze
  INTENTS = %w[ task event ].freeze
  LONGEST = 100_000
  # How long after a message its files can still come. The assistant sends each one
  # by itself, after the text.
  TOGETHER = 1.minute
  # How a notification says what came without text.
  FILES = { "photo" => %w[ Foto fotos ], "video" => %w[ Vídeo vídeos ], "audio" => %w[ Áudio áudios ], "voice" => %w[ Áudio áudios ] }.freeze

  belongs_to :channel
  has_many :questions, -> { order(:position) }, dependent: :destroy, inverse_of: :message
  has_many :attachments, -> { order(:position) }, dependent: :destroy, inverse_of: :message

  validates :author, inclusion: { in: AUTHORS }
  validates :state, inclusion: { in: ->(message) { STATES.fetch(message.author, []) } }
  validates :text, length: { maximum: LONGEST }
  validates :intent, inclusion: { in: INTENTS }, allow_nil: true
  validates :text, presence: true, if: -> { author == "owner" && attachments.empty? }
  # What he records is the whole message.
  validate(if: -> { author == "owner" && voice }) { errors.add(:attachments, :invalid) if text.present? || attachments.many? }

  scope :for_devices, -> { includes(:attachments, questions: :options) }
  scope :ended, -> { where(author: "assistant", state: "done").order(:id) }
  scope :worth_telling, -> { ended.where(quiet: false) }
  scope :waiting, -> { where(state: "waiting").order(:id) }

  # A new message interrupts what the assistant is doing, and a capture must not. It waits
  # until its channel is free, after the other messages there, one at a time. An older
  # plugin would have a temporary conversation answered with all the powers of the
  # assistant, so it only goes to one that asks for them.
  def self.to_deliver(temporary: false)
    found = waiting.includes(:channel, :attachments).select { |message| temporary || !message.channel.temporary? }
    said, captured = found.partition { |message| message.intent.nil? }
    talking = said.map(&:channel_id)
    captured = captured.uniq(&:channel_id).reject { |message| talking.include?(message.channel_id) || message.channel.taken? }
    (said + captured).sort_by(&:id)
  end

  def ask(asked)
    transaction do
      asked.each.with_index(1) do |question, position|
        options = question[:options].map.with_index(1) { |option, place| QuestionOption.new(**option, position: place) }
        questions.create!(**question, position:, options:)
      end
      # Buttons are sent with their message.
      Change.record(self)
    end
  end

  # The one before this one, which wasn't saved yet.
  def previous = @previous ||= channel.messages.order(:id).last

  # Whether these photos belong with the ones that have just come. He then opens
  # and saves them together.
  def more_photos?
    follows? && state == "done" && previous.state == "done" && previous.questions.empty? && !previous.reminder && [ self, previous ].all?(&:photos?) &&
      files.size + previous.files.size <= Attachment::MOST
  end

  # What was sent with it, without its spoken version, which can come much later.
  def files = attachments.reject(&:voice?)
  def photos? = files.any? && files.all? { |file| file.kind == "photo" }

  def add(photos)
    count = attachments.size
    photos.each { |photo| photo.update!(message: self, position: count + photo.position) }
    touch
    # Files are sent to the devices with their message.
    Change.record(self)
    self
  end

  # Whether he should be told about the text before it, and not about this file.
  # Once he has seen that text, the file is what is new.
  def goes_with_the_last?
    follows? && (!previous.quiet || previous.files.any?) && (channel.read_at.nil? || channel.read_at < previous.updated_at)
  end

  # Whether it has buttons, and there is nothing left for him to tap.
  def over? = questions.any? && questions.none?(&:open?)

  def suggestions? = questions.any?(&:suggestion?)

  # What kind of notification it is. What he said waits for the message that ends a turn, so
  # after that one the assistant speaks by itself. See docs/decisions/0041-notifications-of-the-app.md
  def told_as
    return "permission" if permission
    return "asking" if asking || questions.reject(&:suggestion?).any?
    return "reminder" if reminder

    answers = channel.temporary? || channel.messages.exists?(author: "owner", id: (channel.answered_message_id + 1)...id)
    answers ? "answer" : "news"
  end

  # Whether a device showed it to the end. What was told after it also settles the channel.
  def seen? = channel.settled_message_id >= id && channel.read_at.present? && channel.read_at >= updated_at

  def preview = Preview.of(text.presence || questions.first&.text.to_s).presence || files_in_words

  def to_notification = { title: channel.name, body: preview, path: "/conversas/#{channel_id}", tag: "channel-#{channel_id}" }

  def to_device = { id:, channel_id:, author:, text:, state:, speech:, intent:, sent_at: sent_at.iso8601(3), questions: questions.map(&:to_device), attachments: attachments.map(&:to_device) }

  private
    # Files without words, right after something that the assistant wrote.
    def follows? = text.blank? && attachments.any? && previous&.author == "assistant" && previous.updated_at > TOGETHER.ago

    def files_in_words
      one, many = FILES[attachments.first&.kind] if attachments.map(&:kind).uniq.one?
      return "#{attachments.size} #{many || "arquivos"}" if attachments.many?

      one || attachments.first&.name.to_s.truncate(Preview::LONGEST)
    end
end
