# For what is written to the notes of the vault, and can be refused.
module ChangesNotes
  extend ActiveSupport::Concern

  # Not 503 for the vault: that is how a device knows that Lifeboard is off.
  STATUSES = {
    changed_in_vault: :conflict, next_changed: :conflict, already_there: :conflict, only_today: :unprocessable_content,
    unsupported_recurrence: :unprocessable_content, unsupported_task: :unprocessable_content, no_task_section: :unprocessable_content,
    invalid_task: :unprocessable_content, invalid_date: :unprocessable_content, vault_unavailable: :internal_server_error
  }.freeze

  included do
    include OwnerOnly

    rescue_from(Vault::Refused) { |refused| refuse(refused.code) }
    rescue_from(Vault::Reader::Unavailable, SystemCallError) { refuse(:vault_unavailable) }
    rescue_from(ActiveRecord::RecordNotFound) { not_found }
  end

  private
    def refuse(code) = render(json: { error: code }, status: STATUSES.fetch(code))
end
