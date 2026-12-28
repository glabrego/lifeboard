# The key pair that identifies this server to the push services: RFC 8292. It is
# made once, because the devices that subscribed only accept this one.
class PushKey < ApplicationRecord
  LASTS = 12.hours

  encrypts :pem

  # The first one counts, even if two devices ask at the same moment.
  def self.current
    first || begin
      create!(pem: OpenSSL::PKey::EC.generate(Push::Encryption::CURVE).to_pem)
      first
    end
  end

  def public_key = encode(pair.public_key.to_octet_string(:uncompressed))

  # Good for one service, which is the origin of the address of the device.
  def authorization(origin)
    claims = { aud: origin, exp: LASTS.from_now.to_i, sub: Rails.configuration.x.push.contact }
    signed = [ { typ: "JWT", alg: "ES256" }, claims ].map { |part| encode(part.to_json) }.join(".")
    "vapid t=#{signed}.#{encode(sign(signed))}, k=#{public_key}"
  end

  private
    def pair = @pair ||= OpenSSL::PKey.read(pem)
    def encode(bytes) = Base64.urlsafe_encode64(bytes, padding: false)

    # OpenSSL answers in ASN.1, and here the two numbers go one after the other.
    def sign(text)
      OpenSSL::ASN1.decode(pair.sign("SHA256", text)).value.map { |number| number.value.to_s(2).rjust(32, "\0") }.join
    end
end
