module Push
  # Encrypts what the app gets, so that Apple can't read it: AES-256-GCM, in the format that
  # CryptoKit opens, which is the nonce, the text and the tag.
  module Seal
    NONCE = 12
    TAG = 16

    module_function

    # The secret comes from the device, in base64. Only tests choose the nonce.
    def seal(text, secret, nonce: SecureRandom.bytes(NONCE))
      cipher = OpenSSL::Cipher.new("aes-256-gcm").encrypt
      cipher.key = Base64.strict_decode64(secret)
      cipher.iv = nonce
      encrypted = cipher.update(text) + cipher.final
      Base64.strict_encode64(nonce + encrypted + cipher.auth_tag(TAG))
    end
  end
end
