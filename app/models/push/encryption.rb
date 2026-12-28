module Push
  # Encrypts a notification so that only the device can read it, and not the
  # service that carries it: RFC 8291, with the format of RFC 8188.
  module Encryption
    class InvalidKeys < StandardError; end

    CURVE = "prime256v1"
    RECORD_SIZE = 4096
    # Marks the end of the last record, which here is the only one.
    LAST = "\x02".b.freeze

    module_function

    # The device gives its public key and "auth". The sender is a new pair for
    # each notification, and only tests choose it and the salt.
    def encrypt(text, p256dh:, auth:, sender: OpenSSL::PKey::EC.generate(CURVE), salt: SecureRandom.bytes(16))
      receiver, auth = decode(p256dh, 65), decode(auth, 16)
      sender_key = sender.public_key.to_octet_string(:uncompressed)
      shared = sender.dh_compute_key(OpenSSL::PKey::EC::Point.new(sender.group, OpenSSL::BN.new(receiver, 2)))
      material = derive(shared, auth, "WebPush: info\0".b + receiver + sender_key, 32)

      cipher = OpenSSL::Cipher.new("aes-128-gcm").encrypt
      cipher.key = derive(material, salt, "Content-Encoding: aes128gcm\0", 16)
      cipher.iv = derive(material, salt, "Content-Encoding: nonce\0", 12)
      encrypted = cipher.update(text.b + LAST) + cipher.final
      [ salt, RECORD_SIZE, sender_key.bytesize, sender_key ].pack("a* N C a*") + encrypted + cipher.auth_tag
    rescue OpenSSL::PKey::EC::Point::Error
      raise InvalidKeys
    end

    def derive(material, salt, info, length) = OpenSSL::KDF.hkdf(material, salt:, info:, length:, hash: "SHA256")

    def decode(text, size)
      bytes = Base64.urlsafe_decode64(text.to_s)
      bytes.bytesize == size ? bytes : raise(InvalidKeys)
    rescue ArgumentError
      raise InvalidKeys
    end
  end
end
