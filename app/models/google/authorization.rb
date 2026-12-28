module Google
  # Asks for permission to read and change his calendars, with OAuth and PKCE.
  # The state is random, kept here and good for one answer in a few minutes.
  class Authorization
    # Nothing narrower can change events, or list calendars.
    SCOPES = %w[ calendar.events calendar.calendarlist.readonly ].map { |name| "https://www.googleapis.com/auth/#{name}" }.freeze
    LASTS = 10.minutes

    def initialize(account, redirect_uri:)
      @account = account
      @redirect_uri = redirect_uri
    end

    # The address in Google where he gives the permission.
    def start
      state, verifier = SecureRandom.urlsafe_base64(32), SecureRandom.urlsafe_base64(64)
      @account.update!(state_digest: digest(state), code_verifier: verifier, state_expires_at: LASTS.from_now)

      "#{Rails.configuration.x.google.authorize_url}?" + {
        client_id: @account.client_id, redirect_uri: @redirect_uri, response_type: "code", scope: SCOPES.join(" "), state:,
        code_challenge: Digest::SHA256.base64digest(verifier).tr("+/", "-_").delete("="), code_challenge_method: "S256",
        access_type: "offline", prompt: "consent"
      }.to_query
    end

    # What he had before still works if this fails.
    def finish(state:, code:, error:)
      verifier = use(state)
      raise Error, "refused" if error == "access_denied"
      raise Error, "failed" if error.present? || code.blank?

      tokens = Http.post_form(URI(Rails.configuration.x.google.token_url), {
        grant_type: "authorization_code", code:, code_verifier: verifier, redirect_uri: @redirect_uri,
        client_id: @account.client_id, client_secret: @account.client_secret
      })
      raise Error, "missing_scopes" if (SCOPES - tokens["scope"].to_s.split).any?
      raise Error, "no_refresh_token" if tokens["refresh_token"].blank?

      @account.update!(refresh_token: tokens["refresh_token"])
    end

    private
      # Only the first of two answers with the same state finds it.
      def use(state)
        waiting = GoogleAccount.where(id: @account.id, state_digest: digest(state.to_s)).where(state_expires_at: Time.current..)
        verifier = waiting.first&.code_verifier
        used = waiting.update_all(state_digest: nil, code_verifier: nil, state_expires_at: nil)
        raise Error, "expired" unless verifier && used == 1

        @account.reload
        verifier
      end

      def digest(state) = Digest::SHA256.hexdigest(state)
  end
end
