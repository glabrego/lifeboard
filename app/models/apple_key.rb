# The key that Apple gave to send notifications to the app. Without it nothing is sent there.
# See docs/decisions/0041-notifications-of-the-app.md
class AppleKey < ApplicationRecord
  # Apple refuses a signature older than an hour, and also a new one each time.
  LASTS = 40.minutes
  SIGNING = Mutex.new

  encrypts :pem, :key_id, :team_id

  validates :key_id, :team_id, format: { with: /\A[A-Z0-9]{10}\z/ }
  validate { errors.add(:pem, :invalid) unless usable? }

  class << self
    attr_accessor :signed

    def current = first

    # There is only one, and another takes its place.
    def keep(**key) = (first || new).update!(key)
  end

  def authorization
    SIGNING.synchronize do
      last = self.class.signed
      last = self.class.signed = { key: [ id, updated_at ], at: Time.current, token: sign } unless last && last[:key] == [ id, updated_at ] && last[:at].after?(LASTS.ago)
      last[:token]
    end
  end

  private
    def sign = Push::Signed.token(pair, { iss: team_id, iat: Time.current.to_i }, kid: key_id)
    # Without a password, or it would stop to ask for one.
    def pair = OpenSSL::PKey.read(pem, "")

    def usable?
      pair.is_a?(OpenSSL::PKey::EC) && pair.group.curve_name == Push::Encryption::CURVE && pair.verify("SHA256", pair.sign("SHA256", "Lifeboard"), "Lifeboard")
    rescue OpenSSL::PKey::PKeyError, TypeError
      false
    end
end
