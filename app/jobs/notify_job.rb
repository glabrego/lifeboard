# Decides if there is something to tell him about a channel. During a turn the
# assistant writes many messages, so only the last one is told, when it ends. A
# question can't wait for that, because the assistant is waiting for him.
# See docs/decisions/0024-notifications.md
class NotifyJob < ApplicationJob
  # Time for a device that is showing the conversation to say so.
  WAIT = 4.seconds

  discard_on ActiveJob::DeserializationError

  def self.soon(channel, question = nil) = set(wait: WAIT).perform_later(channel, question)

  def perform(channel, question = nil)
    message = question ? question.message : channel.messages.ended.last
    return if message.nil? || (question ? !question.open? : channel.working)
    # Also when nobody is told, so it doesn't come up later as if it were new.
    return unless channel.settle(message.id) && channel.notifies

    PushSubscription.find_each { |subscription| SendNotificationJob.perform_later(subscription, message) }
  end
end
