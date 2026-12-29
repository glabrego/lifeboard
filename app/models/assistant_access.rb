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

  # What was going on when it stopped won't be finished, and he isn't told about
  # it. An answer still being written is left out, because it goes on when it was
  # Lifeboard that stopped. So are the suggestions that it says are still running,
  # and the voices that it is still making.
  def start_over(running: [], speeches: [])
    Channel.where(working: true).find_each do |channel|
      channel.receiver.then { |receiver| receiver.settle(receiver.messages.ended.last&.id.to_i) }
      channel.update!(working: false)
    end
    Message.where(state: "writing").find_each { |message| message.update!(state: "done") }
    # It has these, even if Lifeboard stopped before it could confirm them.
    Question.to_deliver.where(key: running).update_all(delivered_at: Time.current)
    Question.in_progress.where.not(key: running).find_each { |question| question.report("failed", Question::INTERRUPTED) }
    Message.to_speak.where(id: speeches).find_each(&:start_speech)
    Message.where(speech: "making").where.not(id: speeches).find_each(&:fail_speech)
    # It never comes back to what it already has.
    Attachment.recorded.where(transcript: nil, messages: { state: "delivered" }).find_each { |voice| voice.transcribe("") }
    seen
  end
end
