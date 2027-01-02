require "open3"

module Push
  # Takes a notification to Apple, which only accepts HTTP/2. Ruby doesn't speak it, and curl
  # does. Everything goes through its input, because other programs can see the arguments.
  module Apple
    HOSTS = { "sandbox" => "https://api.sandbox.push.apple.com", "production" => "https://api.push.apple.com" }.freeze
    TOPIC = "dev.glabrego.lifeboard"
    # How long Apple keeps a notification for a device that is off.
    KEPT_FOR = 1.day

    module_function

    # The status that Apple answers, and its reason when there is one.
    def deliver(body, token:, environment:, authorization:)
      answer = curl(
        "url" => "#{Rails.configuration.x.push.url || HOSTS.fetch(environment)}/3/device/#{token}",
        "header" => [
          "authorization: bearer #{authorization}", "content-type: application/json", "apns-topic: #{TOPIC}",
          "apns-push-type: alert", "apns-expiration: #{KEPT_FOR.from_now.to_i}"
        ],
        "data-raw" => body, "write-out" => "\n%{http_code}", "connect-timeout" => "5", "max-time" => "20"
      )
      *said, status = answer.lines
      [ status.to_i, reason(said.join) ]
    end

    # Without the settings that it may have on this machine. What it says about an error is
    # dropped, because it can have the address.
    def curl(options)
      lines = options.flat_map { |name, values| Array(values).map { |value| "#{name} = #{quote(value)}" } }
      answer, _, ended = Open3.capture3("curl", "--disable", "--config", "-", stdin_data: [ "http2", "silent", *lines, "" ].join("\n"))
      ended.success? ? answer : raise(Failed, "Apple is unreachable")
    rescue SystemCallError
      raise Failed, "curl didn't run"
    end

    def quote(value) = %("#{value.gsub(/["\\]/) { |sign| "\\#{sign}" }.gsub("\n", "\\n")}")

    # It goes to the log, so only a word.
    def reason(said)
      JSON.parse(said)["reason"].to_s[/\A\w+\z/] if said.present?
    rescue JSON::ParserError
      nil
    end
  end
end
