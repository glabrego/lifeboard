# Deletes the originals of the conversations after their time, and what was left
# behind. It runs every hour, so a machine that was off or asleep doesn't miss it.
class DeleteOldFilesJob < ApplicationJob
  limits_concurrency to: 1, key: "files" if respond_to?(:limits_concurrency)

  def perform = Attachment.clean_up
end
