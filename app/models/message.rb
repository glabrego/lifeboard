# What he or the assistant wrote in a channel. The text has Markdown.
class Message < ApplicationRecord
  include Synced

  AUTHORS = %w[ owner assistant ].freeze
  # His wait until the assistant takes them. The assistant's grow while written.
  STATES = { "owner" => %w[ waiting delivered ], "assistant" => %w[ writing done ] }.freeze
  LONGEST = 100_000

  belongs_to :channel
  has_one :question, dependent: :destroy
  has_many :attachments, -> { order(:position) }, dependent: :destroy, inverse_of: :message

  validates :author, inclusion: { in: AUTHORS }
  validates :state, inclusion: { in: ->(message) { STATES.fetch(message.author, []) } }
  validates :text, length: { maximum: LONGEST }
  validates :text, presence: true, if: -> { author == "owner" && attachments.empty? }

  scope :for_devices, -> { includes(:attachments, question: :options) }
  scope :ended, -> { where(author: "assistant", state: "done").order(:id) }
  scope :worth_telling, -> { ended.where(quiet: false) }
  scope :waiting, -> { where(state: "waiting").order(:id) }

  def ask(key:, options:)
    transaction do
      create_question!(key:).tap do |question|
        options.each.with_index(1) { |option, position| question.options.create!(position:, **option) }
      end
      # Buttons are sent with their message.
      Change.record(self)
    end
  end

  def to_notification = { title: channel.name, body: Preview.of(text), path: "/conversas/#{channel_id}", tag: "channel-#{channel_id}" }

  def to_device = { id:, channel_id:, author:, text:, state:, sent_at: sent_at.iso8601(3), question: question&.to_device, attachments: attachments.map(&:to_device) }
end
