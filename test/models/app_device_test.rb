require "test_helper"
require_relative "../support/push_helper"

class AppDeviceTest < ActiveSupport::TestCase
  include PushHelper

  setup do
    apple_key
    @channel = Channel.add("notas", "Notas")
    @message = @channel.messages.create!(author: "assistant", text: "**Regar** a horta", state: "done", sent_at: Time.current)
    @device = install("iphone")
  end

  test "Apple only gets the address and what kind it is" do
    freeze_time
    @message.ask([ { key: "action:rega", text: "Anotar", options: [ { label: "Já reguei", value: "a", style: "primary" } ] } ])
    @device.tell(@message, "answer")

    question = @message.questions.sole
    assert_equal [ {
      "device" => "iphone", "message" => @message.id, "channel" => @channel.id, "name" => "Notas", "temporary" => false, "kind" => "answer", "text" => "Regar a horta",
      "question" => { "id" => question.id, "options" => [ { "id" => question.options.sole.id, "label" => "Já reguei", "style" => "primary" } ] },
      "aps" => { "alert" => { "title" => "Lifeboard", "body" => "Mensagem nova" }, "mutable-content" => 1, "sound" => "default", "interruption-level" => "active", "thread-id" => "channel-#{@channel.id}" }
    } ], @push.apps

    request = @push.requests.sole
    assert_equal({ "typ" => "JWT", "alg" => "ES256", "kid" => "MADEUPKEY1", "iss" => "MADEUPTEAM", "iat" => Time.current.to_i }, request[:claims])
    assert_equal [ "dev.glabrego.lifeboard", "alert", 1.day.from_now.to_i.to_s ], request.values_at("HTTP_APNS_TOPIC", "HTTP_APNS_PUSH_TYPE", "HTTP_APNS_EXPIRATION")
  end

  test "each kind has its words, its sound and its level" do
    other = install("ipad", breaks_focus: true)
    shown = ->(device, kind) do
      device.tell(@message, kind)
      @push.apps.last["aps"].then { |aps| [ aps["alert"]["body"], aps["sound"], aps["interruption-level"] ] }
    end
    {
      "permission" => "Esperando sua resposta", "asking" => "Esperando sua resposta", "answer" => "Mensagem nova", "news" => "Mensagem nova", "reminder" => "Lembrete"
    }.each do |kind, words|
      assert_equal [ words, "default", "active" ], shown[@device, kind], kind
      assert_equal [ words, "default", kind == "reminder" ? "time-sensitive" : "active" ], shown[other, kind], kind
    end

    # Only what nobody asked for follows the channel.
    @message.channel.notify_with("silent")
    assert_equal [ "Mensagem nova", nil, "passive" ], shown[@device, "news"]
    assert_equal [ "Mensagem nova", "default", "active" ], shown[@device, "answer"]
    assert_equal [ "Lembrete", "default", "time-sensitive" ], shown[other, "reminder"]
  end

  test "buttons only for one open question with few options, and never for a permission" do
    question = ->(kind = "asking") do
      @device.tell(@message.reload, kind)
      @push.apps.last["question"]&.fetch("id")
    end
    ask = ->(count) { { key: SecureRandom.hex, text: "Qual?", options: Array.new(count) { |place| { label: "Opção #{place}", value: place.to_s } } } }
    assert_nil question.call

    @message.ask([ ask[3] ])
    assert_equal @message.questions.sole.id, question.call
    assert_nil question.call("permission")
    @message.questions.sole.close
    assert_nil question.call

    @message.questions.destroy_all
    @message.ask([ ask[4] ])
    assert_nil question.call
    @message.questions.destroy_all
    @message.ask([ ask[1], ask[1] ])
    assert_nil question.call
  end

  test "fits what Apple takes, by cutting the text and then the buttons" do
    @message.update!(text: "☕" * 150)
    sent = ->(size) do
      @message.questions.destroy_all
      @message.ask([ { key: SecureRandom.hex, options: Array.new(3) { { label: "a" * size, value: "1" } } } ])
      @device.tell(@message.reload, "asking")
      assert_operator @push.requests.last[:size], :<, 4096
      @push.apps.last
    end
    assert_equal "☕" * 150, sent[100]["text"]
    sent[850].then do |content|
      assert_includes 1..149, content["text"].length
      assert_equal [ "a" * 850 ] * 3, content["question"]["options"].map { |option| option["label"] }
    end
    assert_equal [ "☕" * 150, nil ], sent[2000].values_at("text", "question")
  end

  test "a device that is gone is removed" do
    [ [ 400, "BadDeviceToken" ], [ 400, "DeviceTokenNotForTopic" ], [ 410, "Unregistered" ], [ 410, "ExpiredToken" ] ].each do |status, reason|
      @push.status, @push.reason = status, reason
      install("iphone").tell(@message, "news")
      assert_empty AppDevice.all, reason
    end
  end

  test "any other answer is a failure that says only the reason" do
    { [ 403, "InvalidProviderToken" ] => "Apple answered 403 InvalidProviderToken", [ 503, nil ] => "Apple answered 503", [ 500, "a b\n#{@device.token}" ] => "Apple answered 500" }.each do |(status, reason), message|
      @push.status, @push.reason = status, reason
      assert_equal message, assert_raises(Push::Failed) { @device.tell(@message, "news") }.message
    end
    @push.stop
    assert_equal "Apple is unreachable", assert_raises(Push::Failed) { @device.tell(@message, "news") }.message
    assert_equal 1, AppDevice.count
  end

  test "without a key nothing is sent and nothing fails" do
    AppleKey.delete_all
    @device.tell(@message, "news")
    assert_empty @push.requests
  end

  test "signs again only after 40 minutes, or with another key" do
    times = -> do
      @device.tell(@message, "news")
      @push.requests.last[:claims].values_at("iat", "kid")
    end
    freeze_time
    first = times.call
    travel 39.minutes
    assert_equal first, times.call
    travel 2.minutes
    assert_equal [ Time.current.to_i, "MADEUPKEY1" ], times.call
    travel 1.minute
    AppleKey.current.update!(key_id: "MADEUPKEY2")
    assert_equal [ Time.current.to_i, "MADEUPKEY2" ], times.call
  end

  test "curl gets everything through its input, in the address of each environment" do
    Rails.configuration.x.push.url = nil
    Dir.mktmpdir do |dir|
      curl = Pathname(dir).join("curl")
      curl.write("#!/bin/sh\necho \"$@\" > #{dir}/arguments\nenv > #{dir}/environment\ncat > #{dir}/input\nprintf '\\n200'\n")
      curl.chmod(0o700)
      path, ENV["PATH"] = ENV["PATH"], "#{dir}:#{ENV["PATH"]}"
      { "sandbox" => "https://api.sandbox.push.apple.com", "production" => "https://api.push.apple.com" }.each do |environment, host|
        @device.update!(environment:)
        @device.tell(@message, "news")
        input = curl.dirname.join("input").read
        assert_includes input, %(url = "#{host}/3/device/#{@device.token}"\n)
        %w[ http2 max-time connect-timeout ].each { |option| assert_match(/^#{option}/, input) }
        assert_equal "--disable --config -\n", curl.dirname.join("arguments").read
        assert_not_includes curl.dirname.join("environment").read, @device.token
      end
    ensure
      ENV["PATH"] = path
    end
  end
end
