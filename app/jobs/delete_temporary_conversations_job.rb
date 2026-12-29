# Deletes the temporary conversations that he doesn't use anymore. It runs every hour, so a
# machine that was off or asleep doesn't miss it.
# See docs/decisions/0029-temporary-conversations.md
class DeleteTemporaryConversationsJob < ApplicationJob
  limits_concurrency to: 1, key: "conversations" if respond_to?(:limits_concurrency)

  def perform = Channel.delete_unused
end
