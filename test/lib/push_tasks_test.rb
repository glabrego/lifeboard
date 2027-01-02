require "test_helper"
require "rake"
require_relative "../support/push_helper"

class PushTasksTest < ActiveSupport::TestCase
  include PushHelper

  setup do
    Rails.application.load_tasks unless Rake::Task.task_defined?("push:key")
    @pair = OpenSSL::PKey::EC.generate("prime256v1")
    @dir = Pathname(Dir.mktmpdir)
  end

  teardown { @dir.rmtree }

  test "saves the key, and another one takes its place" do
    assert_output("saved\n", "") { run_task "key", file, "MADEUPTEAM" }
    assert_equal [ "MADEUPKEY1", "MADEUPTEAM", @pair.private_to_pem ], AppleKey.sole.then { |key| [ key.key_id, key.team_id, key.pem ] }

    ENV["LIFEBOARD_APPLE_TEAM"] = "OTHERTEAM1"
    assert_output("saved\n", "") { run_task "key", file("AuthKey_MADEUPKEY2.p8") }
    assert_equal %w[ MADEUPKEY2 OTHERTEAM1 ], AppleKey.sole.then { |key| [ key.key_id, key.team_id ] }
  ensure
    ENV.delete("LIFEBOARD_APPLE_TEAM")
  end

  test "refuses what can't sign, without showing it" do
    other = OpenSSL::PKey::EC.generate("secp384r1").private_to_pem
    [
      [ file("key.p8"), "MADEUPTEAM" ], [ @dir.join("AuthKey_MADEUPKEY9.p8").to_s, "MADEUPTEAM" ], [ file, nil ], [ file, "team" ], [ nil, nil ],
      [ file(content: "made up"), "MADEUPTEAM" ], [ file(content: @pair.public_to_pem), "MADEUPTEAM" ], [ file(content: other), "MADEUPTEAM" ],
      [ file(content: @pair.private_to_pem(OpenSSL::Cipher.new("aes-128-cbc"), "made up")), "MADEUPTEAM" ]
    ].each do |arguments|
      output, error = capture_io { assert_raises(SystemExit) { run_task "key", *arguments } }
      assert_empty output
      assert_match(/\ANot saved/, error)
      assert_not_includes error, "BEGIN"
    end
    assert_empty AppleKey.all
  end

  test "sends a test to each device, and prints only what Apple answers" do
    assert_match "key", stopped
    apple_key
    assert_match "device", stopped
    install "iphone"
    install "ipad"
    assert_match "channel", stopped
    channel = Channel.add("geral", "Geral")

    assert_output("1 (sandbox): 200\n2 (sandbox): 200\n", "") { run_task "test" }
    assert_equal [ [ "iphone", channel.id, "Notificação de teste" ], [ "ipad", channel.id, "Notificação de teste" ] ], @push.apps.map { |app| app.values_at("device", "channel", "text") }
    assert_empty Message.all

    # It is only a test, so the device stays.
    @push.status, @push.reason = 400, "BadDeviceToken"
    assert_output("1 (sandbox): 400 BadDeviceToken\n2 (sandbox): 400 BadDeviceToken\n", "") { run_task "test" }
    assert_equal 2, AppDevice.count
    @push.stop
    assert_output("1 (sandbox): Apple is unreachable\n2 (sandbox): Apple is unreachable\n", "") { run_task "test" }
  end

  private
    def run_task(name, *arguments) = Rake::Task["push:#{name}"].tap(&:reenable).invoke(*arguments)
    def stopped = capture_io { assert_raises(SystemExit) { run_task "test" } }.last
    def file(name = "AuthKey_MADEUPKEY1.p8", content: @pair.private_to_pem) = @dir.join(name).tap { |path| path.write(content) }.to_s
end
