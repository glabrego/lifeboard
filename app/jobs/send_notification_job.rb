# One for each device, so a failure in one doesn't repeat the others.
class SendNotificationJob < ApplicationJob
  discard_on ActiveJob::DeserializationError
  # For about two minutes. After that it isn't news anymore.
  retry_on(Push::Failed, wait: :polynomially_longer, attempts: 4) { |job, error| job.logger.error "Notification not sent: #{error.message}" }

  # Only what identifies the message, because the arguments go to the log.
  def perform(device, message, kind = nil) = device.tell(message, kind)
end
