module Google
  # Requests to Google, with every problem turned into a Google::Error.
  module Http
    TIMEOUTS = { open_timeout: 5, read_timeout: 10, write_timeout: 10 }.freeze
    UNREACHABLE = [ SystemCallError, SocketError, IOError, Timeout::Error, OpenSSL::SSL::SSLError, Net::ProtocolError, Net::HTTPBadResponse ].freeze
    TOKEN_CODES = {
      "invalid_grant" => "revoked", "invalid_client" => "wrong_client", "unauthorized_client" => "wrong_client", "deleted_client" => "wrong_client"
    }.freeze
    CODES = { 401 => "unauthorized", 404 => "not_found", 410 => "gone", 412 => "changed", 429 => "rate_limited" }.freeze

    module_function

    def post_form(uri, fields)
      send_request(Net::HTTP::Post.new(uri).tap { |request| request.set_form_data(fields) })
    end

    def send_request(request)
      uri = request.uri
      response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", **TIMEOUTS) { |http| http.request(request) }
      answer = parse(response.body)
      return answer if response.is_a?(Net::HTTPSuccess) && answer

      raise Error, code(response.code.to_i, answer || {})
    rescue *UNREACHABLE
      raise Error, "unreachable"
    end

    def parse(body)
      answer = JSON.parse(body.presence || "{}")
      answer if answer.is_a?(Hash)
    rescue JSON::ParserError
      nil
    end

    # The addresses for tokens answer { error: "invalid_grant" }, and the ones
    # for calendars { error: { errors: [ { reason: "notFound" } ] } }.
    def code(status, answer)
      error = answer["error"]
      return TOKEN_CODES.fetch(error, "failed") if error.is_a?(String)
      return CODES.fetch(status, "failed") unless status == 403

      case error.is_a?(Hash) && error.dig("errors", 0, "reason")
      when "rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded" then "rate_limited"
      when "accessNotConfigured" then "api_disabled"
      else "not_allowed"
      end
    end
  end
end
