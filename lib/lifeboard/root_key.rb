require "openssl"
require_relative "paths"

module Lifeboard
  # The only secret kept outside the database. Every other key is derived from
  # it. See docs/decisions/0006-secrets-and-personal-data.md
  module RootKey
    class Invalid < StandardError; end

    module_function

    def derive(purpose, from: read)
      OpenSSL::KDF.hkdf(from, salt: "lifeboard", info: purpose, length: 32, hash: "SHA256").unpack1("H*")
    end

    def read(path = Paths.config_dir.join("root_key"))
      raise Invalid, "Root key not found at #{path}. Run bin/install to create it." unless File.file?(path)
      raise Invalid, "#{path} can be read by other users. Run: chmod 600 #{path}" if File.stat(path).mode.anybits?(0o077)

      key = File.read(path).strip
      raise Invalid, "#{path} must contain 64 hexadecimal characters." unless key.match?(/\A\h{64}\z/)

      key
    end
  end
end
