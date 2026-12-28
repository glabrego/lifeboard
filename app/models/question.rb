# Something the assistant asks with buttons, such as permission to run a command. A
# suggestion is one with its own text, and there can be several in a message. The
# assistant runs what he taps, and says here what came of it.
# See docs/decisions/0027-suggestions-with-buttons.md
class Question < ApplicationRecord
  class Closed < StandardError; end

  OUTCOMES = %w[ running done failed ].freeze
  # In one message.
  MOST = 25
  MOST_OPTIONS = 10
  LONGEST_TEXT = 2000
  LONGEST_LABEL = 100
  LONGEST_RESULT = 500
  INTERRUPTED = "O Dobby reiniciou no meio, e não dá para saber se terminou. Confira antes de tentar de novo."

  belongs_to :message
  has_many :options, -> { order(:position) }, class_name: "QuestionOption", dependent: :delete_all, inverse_of: :question

  validates :key, uniqueness: true
  with_options if: :suggestion? do
    validates :position, numericality: { less_than_or_equal_to: MOST }
    validates :text, length: { maximum: LONGEST_TEXT }
    validates :options, length: { in: 1..MOST_OPTIONS }
    validate { errors.add(:options, :too_long) if options.any? { |option| [ option.label, option.value ].any? { |words| words.to_s.length > LONGEST_LABEL } } }
  end

  scope :suggestions, -> { where.not(text: nil) }
  scope :to_deliver, -> { where.not(answered_at: nil).where(delivered_at: nil, closed_at: nil).order(:id) }
  # The assistant has them, and didn't say how they ended.
  scope :in_progress, -> { suggestions.where.not(delivered_at: nil).where(closed_at: nil) }

  # Only the first answer counts, even with two devices open.
  def answer(option)
    with_lock do
      raise Closed unless open?

      option.update!(chosen: true)
      update!(answered_at: Time.current, outcome: nil, result: nil)
      Change.record(message)
    end
  end

  # The assistant isn't waiting for an answer anymore.
  def close
    with_lock do
      next unless open?

      update!(closed_at: Time.current)
      Change.record(message)
    end
  end

  # What came of a suggestion. It can arrive late or twice, so it never undoes
  # something newer, and nothing changes one that is done.
  def report(outcome, result = nil)
    result = result.to_s.strip.truncate(LONGEST_RESULT, omission: "…").presence
    with_lock do
      next if self.outcome == "done"

      case outcome
      when "running" then start
      when "done" then update!(outcome:, result:, closed_at: closed_at || Time.current)
      when "failed" then give_back(result)
      end
      Change.record(message) if saved_changes?
    end
  end

  def open? = answered_at.nil? && closed_at.nil?
  def suggestion? = !text.nil?

  def to_device = { id:, open: open?, text:, outcome:, result:, options: options.map(&:to_device) }

  private
    # What is running was delivered, even if the confirmation didn't arrive.
    def start = (update!(outcome: "running", delivered_at: delivered_at || Time.current) if answered_at)

    # He can tap it again, unless it was closed.
    def give_back(result)
      # This is about an earlier tap: the assistant doesn't have the last one yet.
      return if answered_at && delivered_at.nil?

      options.select(&:chosen).each { |option| option.update!(chosen: false) }
      update!(outcome: "failed", result:, answered_at: nil, delivered_at: nil)
    end
end
