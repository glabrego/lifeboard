require "openssl"

module Lifeboard
  # Encrypts a whole file, so that without the key nobody can read it or change
  # it unnoticed. Needs only Ruby, because bin/restore uses it without Rails.
  # See docs/decisions/0021-daily-backups.md
  module Sealed
    class Invalid < StandardError; end

    HEADER = "lifeboard-sealed-1\n".b.freeze
    NONCE = 12
    TAG = 16

    module_function

    # The key has 64 hexadecimal characters, as the ones from RootKey.derive.
    def seal(content, key)
      cipher = OpenSSL::Cipher.new("aes-256-gcm").encrypt
      cipher.key = [ key ].pack("H*")
      nonce = cipher.random_iv
      cipher.auth_data = HEADER
      encrypted = cipher.update(content) + cipher.final
      HEADER + nonce + cipher.auth_tag(TAG) + encrypted
    end

    def open(sealed, key)
      sealed = sealed.b
      raise Invalid, "This isn't a Lifeboard backup." unless sealed.start_with?(HEADER) && sealed.bytesize > HEADER.bytesize + NONCE + TAG

      nonce, tag, encrypted = sealed.byteslice(HEADER.bytesize..).unpack("a#{NONCE}a#{TAG}a*")
      cipher = OpenSSL::Cipher.new("aes-256-gcm").decrypt
      cipher.key = [ key ].pack("H*")
      cipher.iv = nonce
      cipher.auth_tag = tag
      cipher.auth_data = HEADER
      cipher.update(encrypted) + cipher.final
    rescue OpenSSL::Cipher::CipherError
      raise Invalid, "The backup is damaged, or was made with another root key."
    end
  end
end
