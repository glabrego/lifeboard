# The key of the program that brings the messages to the assistant. It only opens
# the conversations, and a new one replaces the old. See
# docs/decisions/0023-conversations-in-lifeboard.md
class AssistantAccess < ApplicationRecord
  # It asks for news all the time, so silence means that it stopped.
  SILENCE = 45.seconds

  class << self
    def issue
      token = SecureRandom.hex(32)
      transaction do
        delete_all
        create!(token_digest: digest(token))
      end
      token
    end

    def authenticate(token) = token.present? ? find_by(token_digest: digest(token)) : nil
    def online? = where(seen_at: SILENCE.ago..).exists?

    private
      def digest(token) = Digest::SHA256.hexdigest(token)
  end

  def seen = update_columns(seen_at: Time.current)

  # What was going on when it stopped won't be finished.
  def start_over
    Channel.where(working: true).find_each { |channel| channel.update!(working: false) }
    Message.where(state: "writing").find_each { |message| message.update!(state: "done") }
    seen
  end
end
