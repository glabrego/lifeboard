# What the assistant can do. It runs on the same machine, so requests that came
# through Tailscale are refused, whatever key they have.
class Api::V1::Assistant::BaseController < Api::BaseController
  before_action :require_local
  before_action :require_token

  rescue_from(ActiveRecord::RecordNotFound) { not_found }
  rescue_from(ActiveRecord::RecordInvalid, ActionController::ParameterMissing) { render json: { error: "invalid" }, status: :unprocessable_content }

  private
    FORWARDED = %w[ Tailscale-User-Login X-Forwarded-For X-Forwarded-Host ].freeze

    def require_local
      forbid if FORWARDED.any? { |name| request.headers[name].present? } || !request.local?
    end

    def require_token
      @access = AssistantAccess.authenticate(request.authorization.to_s.delete_prefix("Bearer "))
      forbid unless @access
    end

    # Maybe something to tell him. While it works, the end is still to come.
    def news(channel) = (NotifyJob.soon(channel) unless channel.working)

    def forbid = render(json: { error: "forbidden" }, status: :forbidden)
end
