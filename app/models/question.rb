# Something the assistant asks with buttons, such as permission to run a command.
class Question < ApplicationRecord
  class Closed < StandardError; end

  belongs_to :message
  has_many :options, -> { order(:position) }, class_name: "QuestionOption", dependent: :delete_all, inverse_of: :question

  scope :to_deliver, -> { where.not(answered_at: nil).where(delivered_at: nil).order(:id) }

  # Only the first answer counts, even with two devices open.
  def answer(option)
    with_lock do
      raise Closed if answered_at || closed_at

      option.update!(chosen: true)
      update!(answered_at: Time.current)
      Change.record(message)
    end
  end

  # The assistant isn't waiting for an answer anymore.
  def close
    return if answered_at || closed_at

    update!(closed_at: Time.current)
    Change.record(message)
  end

  def to_device = { id:, open: answered_at.nil? && closed_at.nil?, options: options.map(&:to_device) }
end
