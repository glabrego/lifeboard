require "test_helper"
require_relative "../support/push_helper"

class PushSubscriptionTest < ActiveSupport::TestCase
  include PushHelper

  test "delivers what only the device can read, signed by this server" do
    freeze_time
    subscribe("iphone").deliver(title: "Notas", body: "Anotado, às 8h")
    assert_equal [ { "device" => "iphone", "title" => "Notas", "body" => "Anotado, às 8h" } ], @push.received

    request = @push.requests.sole
    assert_equal [ "86400", "aes128gcm" ], request.values_at(:ttl, :encoding)
    claims = request[:claims]
    assert_equal [ "ES256", @push.url, "https://lifeboard.example.com" ], claims.values_at("alg", "aud", "sub")
    assert_equal 12.hours.from_now.to_i, claims["exp"]
  end

  test "the key of the server is made once" do
    assert_equal PushKey.current.public_key, PushKey.current.public_key
    assert_equal 1, PushKey.count
    assert_equal 65, Base64.urlsafe_decode64(PushKey.current.public_key).bytesize
  end

  test "is forgotten when the service says it is gone" do
    [ 404, 410 ].each do |status|
      @push.status = status
      subscribe("iphone").deliver(title: "Notas")
      assert_empty PushSubscription.all
    end
  end

  test "any other answer is a failure, without the address in it" do
    subscription = subscribe("iphone")
    @push.status = 500
    error = assert_raises(Push::Failed) { subscription.deliver(title: "Notas") }
    assert_equal "answered 500", error.message
    @push.stop
    error = assert_raises(Push::Failed) { subscription.deliver(title: "Notas") }
    assert_equal "unreachable", error.message
    assert_equal 1, PushSubscription.count
  end

  test "the same device is kept once, with its latest keys" do
    first = subscribe("iphone")
    keys = @push.subscribe("other").slice(:p256dh, :auth)
    PushSubscription.keep(endpoint: first.endpoint, **keys)
    assert_equal keys[:auth], PushSubscription.sole.auth
  end

  test "accepts only the known services, over https" do
    Rails.configuration.x.push.url = nil
    keys = @push.subscribe("iphone").slice(:p256dh, :auth)
    valid = ->(endpoint) { PushSubscription.new(endpoint:, **keys).valid? }

    %w[ https://web.push.apple.com/a https://api.push.apple.com/a https://fcm.googleapis.com/fcm/send/a https://updates.push.services.mozilla.com/wpush/v2/a ].each do |endpoint|
      assert valid[endpoint], endpoint
    end
    [
      "http://web.push.apple.com/a", "https://web.push.apple.com:8443/a", "https://dona@web.push.apple.com/a", "https://push.apple.com.example.com/a",
      "https://notpush.apple.com/a", "https://example.com/web.push.apple.com", "https://127.0.0.1/a", "https://web.push.apple.com\n.example.com/a", "web.push.apple.com", "", nil
    ].each { |endpoint| assert_not valid[endpoint], endpoint.inspect }
  end

  test "refuses keys that can't be used" do
    assert_not PushSubscription.new(**@push.subscribe("iphone"), p256dh: "wrong").valid?
  end

  test "addresses and keys are encrypted at rest" do
    given = subscribe("iphone").then { |subscription| [ subscription.endpoint, subscription.p256dh, subscription.auth ] }
    PushKey.current
    rows = %w[ push_subscriptions push_keys ].map { |table| PushKey.connection.select_one("SELECT * FROM #{table}").values.join(" ") }.join
    [ *given, "PRIVATE KEY" ].each { |value| assert_not_includes rows, value }
  end
end
