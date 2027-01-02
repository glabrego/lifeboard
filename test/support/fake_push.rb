require "active_support/all"
require "base64"
require "openssl"
require "puma"
require "puma/server"
require "rack"

# A made-up push service, together with the devices it delivers to. It checks each
# request as the real ones do, and reads it as the browser of the device would. It is
# also a made-up Apple, which takes what goes to the native app.
# Rails tests run it in the same process. The browser tests, and anyone who wants
# to try the screens, run this file:
#
#   bundle exec ruby test/support/fake_push.rb 3800
#   LIFEBOARD_PUSH_URL=http://127.0.0.1:3800 bin/rails server
class FakePush
  Device = Struct.new(:key, :auth)

  attr_reader :received, :requests, :apps
  # The reason goes with a status of Apple, and its key is the one that it gave.
  attr_accessor :status, :reason, :apple_key

  def initialize
    @devices, @received, @requests, @status = {}, [], [], 201
    @secrets, @apps = {}, []
  end

  def listen(port = 0)
    @server = Puma::Server.new(self, nil, min_threads: 1, max_threads: 2, log_writer: Puma::LogWriter.null)
    @port = @server.add_tcp_listener("127.0.0.1", port).addr[1]
    @thread = @server.run
  end

  def url = "http://127.0.0.1:#{@port}"
  def stop = @server.stop(true)
  def wait = @thread.join

  # What the browser of a device gives when it subscribes.
  def subscribe(name)
    device = @devices[name] ||= Device.new(OpenSSL::PKey::EC.generate("prime256v1"), SecureRandom.bytes(16))
    { endpoint: "#{url}/send/#{name}", p256dh: encode(device.key.public_key.to_octet_string(:uncompressed)), auth: encode(device.auth) }
  end

  # What the native app gives when it is opened.
  def install(name, breaks_focus: false)
    secret = @secrets[name] ||= SecureRandom.bytes(32)
    { token: Digest::SHA256.hexdigest(name), environment: "sandbox", secret: Base64.strict_encode64(secret), breaks_focus: }
  end

  def call(env)
    request = Rack::Request.new(env)
    case [ request.request_method, *request.path.split("/").drop(1) ]
    in [ "POST", "devices", name ] then json(subscribe(name))
    in [ "GET", "received" ] then json(@received)
    in [ "POST", "send", name ] then [ take(name, request, env), {}, [] ]
    in [ "POST", "3", "device", token ] then take_for_app(token, request, env)
    else [ 404, {}, [] ]
    end
  end

  # RFC 8291, from the side of the device.
  def self.read(body, key:, auth:)
    salt, _size, length = body.unpack("a16 N C")
    sender, encrypted = body.byteslice(21, length), body.byteslice((21 + length)..)
    shared = key.dh_compute_key(OpenSSL::PKey::EC::Point.new(key.group, OpenSSL::BN.new(sender, 2)))
    material = derive(shared, auth, "WebPush: info\0".b + key.public_key.to_octet_string(:uncompressed) + sender, 32)
    cipher = OpenSSL::Cipher.new("aes-128-gcm").decrypt
    cipher.key = derive(material, salt, "Content-Encoding: aes128gcm\0", 16)
    cipher.iv = derive(material, salt, "Content-Encoding: nonce\0", 12)
    cipher.auth_tag = encrypted.byteslice(-16, 16)
    (cipher.update(encrypted.byteslice(0...-16)) + cipher.final).sub(/\x02\0*\z/n, "")
  end

  # As AES.GCM of CryptoKit does, with the nonce first and the tag last.
  def self.open(sealed, secret)
    bytes = Base64.strict_decode64(sealed)
    cipher = OpenSSL::Cipher.new("aes-256-gcm").decrypt
    cipher.key, cipher.iv, cipher.auth_tag = secret, bytes.byteslice(0, 12), bytes.byteslice(-16, 16)
    (cipher.update(bytes.byteslice(12...-16)) + cipher.final).force_encoding("UTF-8")
  end

  def self.derive(material, salt, info, length) = OpenSSL::KDF.hkdf(material, salt:, info:, length:, hash: "SHA256")

  private
    def json(content) = [ 200, { "content-type" => "application/json" }, [ content.to_json ] ]
    def encode(bytes) = Base64.urlsafe_encode64(bytes, padding: false)

    def take(name, request, env)
      @requests << { ttl: env["HTTP_TTL"], encoding: env["HTTP_CONTENT_ENCODING"], claims: claims(env["HTTP_AUTHORIZATION"]) }
      return @status unless @status == 201

      device = @devices.fetch(name)
      @received << JSON.parse(FakePush.read(request.body.read, key: device.key, auth: device.auth)).merge("device" => name)
      201
    end

    def take_for_app(token, request, env)
      name = @secrets.keys.find { |device| Digest::SHA256.hexdigest(device) == token }
      body = request.body.read
      @requests << { token:, size: body.bytesize, claims: signed(env["HTTP_AUTHORIZATION"].delete_prefix("bearer "), apple_key), **env.slice("HTTP_APNS_TOPIC", "HTTP_APNS_PUSH_TYPE", "HTTP_APNS_EXPIRATION") }
      return [ @status, {}, [ { reason: @reason }.to_json ] ] unless @status == 201

      content = JSON.parse(body)
      @apps << { "device" => name, "aps" => content["aps"], **JSON.parse(FakePush.open(content["sealed"], @secrets.fetch(name))) }
      [ 200, {}, [] ]
    end

    # The key comes with it: RFC 8292.
    def claims(authorization)
      token, public_key = authorization.match(/\Avapid t=([\w.-]+), k=([\w-]+)\z/).captures
      curve = OpenSSL::ASN1::Sequence([ OpenSSL::ASN1::ObjectId("id-ecPublicKey"), OpenSSL::ASN1::ObjectId("prime256v1") ])
      key = OpenSSL::PKey.read(OpenSSL::ASN1::Sequence([ curve, OpenSSL::ASN1::BitString(Base64.urlsafe_decode64(public_key)) ]).to_der)
      signed(token, key)
    end

    # Raises when the signature isn't of this key.
    def signed(token, key)
      signed, signature = token.match(/\A([\w-]+\.[\w-]+)\.([\w-]+)\z/).captures
      r, s = Base64.urlsafe_decode64(signature).unpack("a32 a32").map { |part| OpenSSL::ASN1::Integer(OpenSSL::BN.new(part, 2)) }
      raise "Not signed by this key" unless key.verify("SHA256", OpenSSL::ASN1::Sequence([ r, s ]).to_der, signed)

      signed.split(".").map { |part| JSON.parse(Base64.urlsafe_decode64(part)) }.reduce(:merge)
    end
end

if $PROGRAM_NAME == __FILE__
  push = FakePush.new
  push.listen(Integer(ARGV.fetch(0, 3800)))
  push.wait
end
