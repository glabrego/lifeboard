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
end
