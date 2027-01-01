# Deletes the originals of the conversations and the jobs after their time, and what
# was left behind. It runs every hour, so a machine that was off or asleep doesn't miss it.
class DeleteOldFilesJob < ApplicationJob
  limits_concurrency to: 1, key: "files" if respond_to?(:limits_concurrency)

  def perform
    Job.clean_up
    Attachment.clean_up
  end
end
