require "net/http"

# A device that gets notifications: the address its browser gave, in the push
# service of who makes the browser, and the keys to encrypt what is sent there.
class PushSubscription < ApplicationRecord
  # The server calls these addresses, so nobody can make it call another one.
  SERVICES = /\A(?:(?:[a-z0-9-]+\.)+push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\z/
  TIMEOUTS = { open_timeout: 5, read_timeout: 10, write_timeout: 10 }.freeze
  UNREACHABLE = [ SystemCallError, SocketError, IOError, Timeout::Error, OpenSSL::SSL::SSLError, Net::ProtocolError, Net::HTTPBadResponse ].freeze
  # How long the service keeps a notification for a device that is off.
  KEPT_FOR = 1.day

  encrypts :endpoint, :p256dh, :auth

  before_validation { self.endpoint_digest = self.class.digest(endpoint) }
  validate { errors.add(:endpoint, :invalid) unless known_service? }
  validate { errors.add(:p256dh, :invalid) unless usable_keys? }

  class << self
    # A device confirms its subscription every time Lifeboard is opened.
    def keep(endpoint:, p256dh:, auth:)
      find_or_initialize_by(endpoint_digest: digest(endpoint)).tap { |subscription| subscription.update!(endpoint:, p256dh:, auth:) }
    rescue ActiveRecord::RecordNotUnique
      retry
    end

    def forget(endpoint) = where(endpoint_digest: digest(endpoint)).destroy_all
    def digest(endpoint) = Digest::SHA256.hexdigest(endpoint.to_s)
  end

  # A browser has no silent notifications, so here every kind is the same.
  def tell(message, _kind) = deliver(message.to_notification)

  def deliver(content)
    response = post(Push::Encryption.encrypt(content.to_json, p256dh:, auth:))
    case response
    when Net::HTTPSuccess then nil
    # He turned notifications off in the system, or removed the application.
    when Net::HTTPNotFound, Net::HTTPGone then destroy!
    else raise Push::Failed, "answered #{response.code}"
    end
  rescue *UNREACHABLE
    raise Push::Failed, "unreachable"
  end

  private
    def post(body)
      uri = URI(endpoint)
      request = Net::HTTP::Post.new(uri, {
        "Authorization" => PushKey.current.authorization(uri.origin), "TTL" => KEPT_FOR.to_i.to_s, "Urgency" => "high",
        "Content-Encoding" => "aes128gcm", "Content-Type" => "application/octet-stream"
      })
      request.body = body
      Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", **TIMEOUTS) { |http| http.request(request) }
    end

    def known_service?
      made_up = Rails.configuration.x.push.url
      return endpoint.to_s.start_with?("#{made_up}/") if made_up

      uri = URI(endpoint.to_s)
      uri.is_a?(URI::HTTPS) && uri.port == 443 && uri.userinfo.nil? && uri.host.to_s.match?(SERVICES)
    rescue URI::InvalidURIError
      false
    end

    def usable_keys?
      Push::Encryption.encrypt("", p256dh:, auth:).present?
    rescue Push::Encryption::InvalidKeys
      false
    end
end
