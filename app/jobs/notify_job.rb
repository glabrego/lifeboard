# Decides if there is something to tell him about a channel. During a turn the
# assistant writes many messages, so only the last one is told, when it ends. A
# question can't wait for that, because the assistant is waiting for him, and
# neither can a reminder.
# See docs/decisions/0024-notifications.md and 0041-notifications-of-the-app.md
class NotifyJob < ApplicationJob
  # Time for a device that is showing the conversation to say so.
  WAIT = 4.seconds

  discard_on ActiveJob::DeserializationError

  def self.soon(channel, urgent = nil) = set(wait: WAIT).perform_later(channel, urgent)

  # With the message that can't wait, when there is one.
  def perform(channel, urgent = nil)
    message = urgent || channel.messages.worth_telling.where(reminder: false).last
    return if message.nil? || (urgent.nil? && channel.busy?)

    # Before the end of the turn is marked, because it depends on that.
    kind = message.told_as
    channel.answer_with(message.id) unless urgent
    # He has just tapped them, or did it somewhere else.
    return if message.over? && (urgent || message.suggestions?)

    # Also when nobody is told, so it doesn't come up later as if it were new. A reminder
    # only tells about itself, or it would take the place of an answer that is still to come.
    return unless message.reminder ? !message.seen? : channel.settle(message.id)
    return if kind == "news" && channel.alert == "none"

    devices = [ *PushSubscription.all, *(AppDevice.all if AppleKey.exists?) ]
    devices.each { |device| SendNotificationJob.perform_later(device, message, kind) }
  end
end
