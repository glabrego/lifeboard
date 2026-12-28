# Lifeboard's own client in Google Cloud and the permission he gave to it. None
# of it is ever sent to the browser. See
# docs/decisions/0006-secrets-and-personal-data.md
class GoogleAccount < ApplicationRecord
  encrypts :client_id, :client_secret, :refresh_token, :code_verifier

  def self.current = first_or_initialize

  def client? = client_id.present? && client_secret.present?
  def connected? = client? && refresh_token.present?

  # A token only works with the client it was given to.
  def replace_client(client_id:, client_secret:)
    self.refresh_token = nil if self.client_id != client_id
    update!(client_id:, client_secret:)
  end

  # Removes the access and the events. His edits stay, with their calendars, in
  # case he connects again.
  def disconnect
    transaction do
      update!(refresh_token: nil, state_digest: nil, code_verifier: nil, state_expires_at: nil)
      Calendar.find_each { |calendar| calendar.edits.exists? ? calendar.clear : calendar.destroy! }
      Source.google.destroy!
    end
  end
end
