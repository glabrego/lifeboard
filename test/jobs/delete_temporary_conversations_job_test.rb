require "test_helper"
require_relative "../support/file_helper"

class DeleteTemporaryConversationsJobTest < ActionDispatch::IntegrationTest
  include FileHelper

  setup do
    freeze_time
    @main = Channel.add("geral", "Geral")
    @main.messages.create!(author: "owner", text: "Oi", state: "delivered", sent_at: 1.year.ago)
  end

  test "deletes one 7 days after its last message, with its files, and tells the devices" do
    conversation = start("Oi", attachments: [ upload ])
    travel 3.days
    conversation.messages.create!(author: "assistant", text: "Olá", state: "done", sent_at: Time.current)
    travel 7.days - 1.second
    assert_no_difference(-> { Change.maximum(:id) }) { DeleteTemporaryConversationsJob.perform_now }

    cursor = Change.maximum(:id)
    travel 1.second
    DeleteTemporaryConversationsJob.perform_now
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
    assert_equal [ [ conversation.id ], 2 ], response.parsed_body["collections"].then { |feed| [ feed["channels"]["deleted"], feed["messages"]["deleted"].size ] }
    assert_empty Rails.configuration.x.files_path.glob("**/*").select(&:file?)
    assert_equal [ conversation.key ], Channel.to_forget.pluck(:key)
    # Only the channel is left, however old it is.
    assert_equal [ [ @main.id ], 1 ], [ Channel.kept.ids, Message.count ]
    assert_no_difference(-> { Change.maximum(:id) }) { DeleteTemporaryConversationsJob.perform_now }
  end

  test "what he writes makes it last longer, and opening it doesn't" do
    used, seen = start("Oi"), start("Olá")
    travel 6.days
    post "/api/v1/channels/#{used.id}/messages", params: { text: "E mais", key: "a" }, headers: OWNER, as: :json
    put "/api/v1/channels/#{seen.id}/reading", headers: OWNER
    patch "/api/v1/channels/#{seen.id}", params: { name: "Outra" }, headers: OWNER, as: :json
    travel 1.day
    DeleteTemporaryConversationsJob.perform_now
    assert_equal [ @main.id, used.id ], Channel.kept.ids
  end

  test "never while the assistant is working there" do
    conversation = start("Oi")
    conversation.update!(working: true)
    travel 8.days
    DeleteTemporaryConversationsJob.perform_now
    assert_not conversation.reload.deleted_at
    conversation.update!(working: false)
    DeleteTemporaryConversationsJob.perform_now
    assert conversation.reload.deleted_at
    assert_nil conversation.stop_requested_at
  end

  test "runs every hour" do
    jobs = YAML.load_file(Rails.root.join("config/recurring.yml"))["production"]
    assert_match(/\Aevery hour/, jobs.values.find { |job| job["class"] == "DeleteTemporaryConversationsJob" }["schedule"])
  end

  private
    def start(text, **more)
      post "/api/v1/channels", params: { kind: "temporary", message: { text:, key: SecureRandom.uuid, **more } }, headers: OWNER, as: :json
      Channel.find(response.parsed_body["id"])
    end
end
