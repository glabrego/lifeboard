# Runs every hour but copies once a day, so a day when the machine was off in the
# morning still gets its backup, and a failure is tried again.
class BackUpJob < ApplicationJob
  limits_concurrency to: 1, key: "backup" if respond_to?(:limits_concurrency)

  def perform
    return if Backup.folder.blank? || Source.backup.read_at&.to_date == Date.current

    Backup.new.take
    Source.backup.record_success
  rescue SystemCallError, SQLite3::Exception, Zlib::Error, Lifeboard::Sealed::Invalid, Backup::Failed => error
    Source.backup.record_failure(error)
    logger.error "Backup not made: #{error.class}"
  end
end
