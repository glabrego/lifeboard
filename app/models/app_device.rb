# An iPhone or iPad with the app: the address that Apple gave to it, and the secret that it
# made to read what Apple carries. See docs/decisions/0041-notifications-of-the-app.md
class AppDevice < ApplicationRecord
  ENVIRONMENTS = %w[ sandbox production ].freeze
  SECRET = 32

  encrypts :token, :secret

  normalizes :token, with: ->(token) { token.downcase }

  before_validation { self.token_digest = self.class.digest(token) }
  # It becomes part of an address. Apple doesn't promise its size, which today is 32 bytes.
  validates :token, format: { with: /\A(?:\h\h){32,100}\z/ }
  validates :environment, inclusion: { in: ENVIRONMENTS }
  validate { errors.add(:secret, :invalid) unless key&.bytesize == SECRET }

  class << self
    # A device confirms its token every time the app is opened.
    def keep(token:, **rest)
      find_or_initialize_by(token_digest: digest(token)).tap { |device| device.update!(token:, **rest) }
    rescue ActiveRecord::RecordNotUnique
      retry
    end

    def forget(token) = where(token_digest: digest(token)).destroy_all
    def digest(token) = Digest::SHA256.hexdigest(token.to_s.downcase)
  end

  private
    def key
      Base64.strict_decode64(secret.to_s)
    rescue ArgumentError
      nil
    end
end
