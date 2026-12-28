class ReadGoogleJob < ApplicationJob
  limits_concurrency to: 1, key: "google" if respond_to?(:limits_concurrency)

  def perform
    return unless GoogleAccount.current.connected?

    Google::Reader.new.read
    Source.google.record_success
  rescue Google::Error => error
    # The next run tries again. Until then, pages show the last data and its age.
    Source.google.record_failure(error)
    logger.error "Google Calendar not read: #{error.code}"
  end
end
