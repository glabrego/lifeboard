# The key that Apple gave to send notifications to the app. Without it nothing is sent there.
# See docs/decisions/0041-notifications-of-the-app.md
class AppleKey < ApplicationRecord
  encrypts :pem, :key_id, :team_id

  def self.current = first
end
