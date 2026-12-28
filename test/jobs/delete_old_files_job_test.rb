require "test_helper"
require_relative "../support/file_helper"

class DeleteOldFilesJobTest < ActionDispatch::IntegrationTest
  include FileHelper

  setup { @channel = Channel.add("notas", "Notas") }

  test "deletes the originals after 30 days, tells the devices, and keeps the small copies" do
    freeze_time
    message = say(upload(photo), upload)
    travel 30.days - 1.minute
    assert_no_difference(-> { Change.maximum(:id) }) { DeleteOldFilesJob.perform_now }
    assert_equal 3, stored.size

    cursor = Change.maximum(:id)
    travel 1.minute
    DeleteOldFilesJob.perform_now
    get "/api/v1/changes", params: { epoch: Setting.epoch, since: cursor }
    files = response.parsed_body["collections"]["messages"]["saved"].sole["attachments"]
    assert_equal [ [ "photo", false ], [ "file", false ] ], files.map { |file| file.values_at("kind", "original") }
    assert_equal [ Attachment.first.small_copy ], stored

    get "/api/v1/images/#{files.first["digest"]}.webp"
    assert_response :success
    get "/api/v1/attachments/#{files.first["id"]}/original", headers: OWNER
    assert_response :not_found
    assert_no_difference(-> { Change.maximum(:id) }) { DeleteOldFilesJob.perform_now }
    assert_equal 2, message.attachments.count
  end

  test "deletes what was never sent after a day" do
    freeze_time
    upload photo
    say upload
    travel 1.day - 1.minute
    DeleteOldFilesJob.perform_now
    assert_equal 2, Attachment.count
    travel 1.minute
    DeleteOldFilesJob.perform_now
    assert_equal [ Message.sole.id ], Attachment.pluck(:message_id)
    assert_equal [ Attachment.sole.original ], stored
  end

  test "a file sent at that same moment stays" do
    upload
    attachment = Attachment.sole
    say attachment.device_key
    assert_not attachment.discard
    assert_equal [ attachment.original ], stored
  end

  test "deletes what is on the disk without a record, but not what may still be arriving" do
    say upload(photo)
    kept = stored
    [ %w[ originals sobra ], %w[ originals a.1234.partial ], %w[ small sobra.webp ] ].each do |folder, name|
      Attachment.folder(folder).join(name).write("made up")
    end
    DeleteOldFilesJob.perform_now
    assert_equal 5, stored.size
    old = 25.hours.ago.to_time
    stored.each { |file| file.utime(old, old) }
    DeleteOldFilesJob.perform_now
    assert_equal kept.sort, stored.sort
  end

  test "runs without any file" do
    assert_nothing_raised { DeleteOldFilesJob.perform_now }
  end

  private
    def say(*attachments)
      post "/api/v1/channels/#{@channel.id}/messages", params: { text: "", key: SecureRandom.uuid, attachments: }, headers: OWNER, as: :json
      assert_response :created
      Message.last
    end

    def stored = Rails.configuration.x.files_path.glob("**/*").select(&:file?)
end
