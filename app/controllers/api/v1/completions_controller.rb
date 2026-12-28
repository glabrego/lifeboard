class Api::V1::CompletionsController < Api::BaseController
  include OwnerOnly

  # Not 503 for the vault: that is how a device knows that Lifeboard is off.
  STATUSES = {
    changed_in_vault: :conflict, next_changed: :conflict, only_today: :unprocessable_content,
    unsupported_recurrence: :unprocessable_content, unsupported_task: :unprocessable_content,
    vault_unavailable: :internal_server_error
  }.freeze

  rescue_from(Vault::Refused) { |refused| refuse(refused.code) }
  rescue_from(Vault::Reader::Unavailable, SystemCallError) { refuse(:vault_unavailable) }
  rescue_from(ActiveRecord::RecordNotFound) { not_found }

  def create
    completion.create
    head :no_content
  end

  def destroy
    completion.destroy
    head :no_content
  end

  private
    def completion = Vault::Completion.new(Task.find(params[:task_id]))
    def refuse(code) = render(json: { error: code }, status: STATUSES.fetch(code))
end
