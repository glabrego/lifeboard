require_relative "fake_push"

# Points Lifeboard to a made-up push service.
module PushHelper
  def self.included(tests)
    tests.setup do
      @push = FakePush.new.tap(&:listen)
      Rails.configuration.x.push.url = @push.url
    end
    tests.teardown do
      Rails.configuration.x.push.url = nil
      @push.stop
    end
  end

  def subscribe(name) = PushSubscription.keep(**@push.subscribe(name))
  def install(name, **more) = AppDevice.keep(**@push.install(name, **more))

  # A made-up key of Apple, as the file that it gives.
  def apple_key
    @push.apple_key ||= OpenSSL::PKey::EC.generate("prime256v1")
    AppleKey.current || AppleKey.create!(pem: @push.apple_key.private_to_pem, key_id: "MADEUPKEY1", team_id: "MADEUPTEAM")
  end
end
