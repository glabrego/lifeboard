# For everything that changes data or shows settings. See
# docs/decisions/0017-changes-only-by-the-owner.md
module OwnerOnly
  extend ActiveSupport::Concern

  included do
    before_action :require_owner
    before_action :require_own_page, unless: -> { request.get? || request.head? }
  end

  private
    # Tailscale Serve adds the login and removes any copy sent by the browser.
    def require_owner
      owner = Rails.configuration.x.owner
      return if owner == :anyone

      login = request.headers["Tailscale-User-Login"]
      forbid if owner.blank? || login.blank? || !login.casecmp?(owner)
    end

    # Pages of other sites can't add this header without asking first, and
    # Lifeboard never allows them.
    def require_own_page
      forbid if request.headers["X-Lifeboard"].blank?
    end

    def forbid = render(json: { error: "forbidden" }, status: :forbidden)
end
