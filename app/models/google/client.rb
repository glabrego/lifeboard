module Google
  # The parts of the Google Calendar API that Lifeboard uses. Each one asks for
  # its own access token, which is never stored.
  class Client
    PAGE = 2500

    def initialize(account = GoogleAccount.current)
      @account = account
    end

    def calendars = pages("users/me/calendarList", maxResults: 250).first
    def calendar(id) = request(Net::HTTP::Get, "users/me/calendarList/#{escape(id)}")

    # Every page, and the token to continue from later.
    def events(calendar_id, **query) = pages("calendars/#{escape(calendar_id)}/events", singleEvents: true, maxResults: PAGE, **query)
    def event(calendar_id, id) = request(Net::HTTP::Get, "calendars/#{escape(calendar_id)}/events/#{escape(id)}")

    # Changes only these fields, and only if nobody else changed the event since
    # it was read.
    def patch_event(calendar_id, event, fields)
      request(Net::HTTP::Patch, "calendars/#{escape(calendar_id)}/events/#{escape(event.fetch("id"))}", { sendUpdates: "all" }) do |request|
        request["If-Match"] = event.fetch("etag")
        request["Content-Type"] = "application/json"
        request.body = fields.to_json
      end
    end

    # Best effort: the token is forgotten here in any case.
    def revoke
      Http.post_form(URI(Rails.configuration.x.google.revoke_url), { token: @account.refresh_token })
    rescue Error
      nil
    end

    private
      # An answer cut short must not look like a calendar without events.
      def pages(path, **query)
        items, page = [], nil
        loop do
          answer = request(Net::HTTP::Get, path, page ? query.merge(pageToken: page) : query)
          raise Error, "failed" unless answer["items"].is_a?(Array)

          items.concat(answer["items"])
          page = answer["nextPageToken"]
          return items, answer["nextSyncToken"] unless page
        end
      end

      def request(method, path, query = {})
        uri = URI("#{Rails.configuration.x.google.calendar_url}/#{path}")
        uri.query = query.to_query if query.any?
        request = method.new(uri)
        request["Authorization"] = "Bearer #{access_token}"
        yield request if block_given?
        Http.send_request(request)
      end

      def access_token
        @access_token ||= begin
          raise Error, "revoked" unless @account.connected?

          Http.post_form(URI(Rails.configuration.x.google.token_url), {
            grant_type: "refresh_token", refresh_token: @account.refresh_token,
            client_id: @account.client_id, client_secret: @account.client_secret
          }).fetch("access_token")
        end
      rescue Error => error
        # He took the permission back, or it expired. Only he can give it again.
        @account.update!(refresh_token: nil) if error.code == "revoked" && @account.refresh_token
        raise
      end

      def escape(id) = ERB::Util.url_encode(id)
  end
end
