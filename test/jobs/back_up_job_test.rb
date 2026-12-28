require "test_helper"

class BackUpJobTest < ActiveSupport::TestCase
  setup { @folder = Pathname(Dir.mktmpdir) }
  teardown do
    Rails.configuration.x.backup_path = nil
    @folder.rmtree
  end

  test "makes one backup a day" do
    Rails.configuration.x.backup_path = @folder.join("backups").to_s
    travel_to Time.zone.local(2030, 1, 10, 9, 20) do
      BackUpJob.perform_now
      assert_not Source.backup.failing?
      @folder.join("backups").children.each(&:delete)
      BackUpJob.perform_now
      assert_empty @folder.join("backups").children
    end
    travel_to(Time.zone.local(2030, 1, 11, 0, 20)) { BackUpJob.perform_now }
    assert_equal [ "lifeboard-2030-01-11.sqlite3.gz.sealed" ], @folder.join("backups").children.map { |path| path.basename.to_s }
  end

  test "records a failure and tries again in the next hour" do
    @folder.join("file").write("")
    Rails.configuration.x.backup_path = @folder.join("file").to_s
    BackUpJob.perform_now
    assert Source.backup.failing?

    Rails.configuration.x.backup_path = @folder.to_s
    BackUpJob.perform_now
    assert_not Source.backup.failing?
  end

  test "does nothing without a folder" do
    assert_no_difference("Source.count") { BackUpJob.perform_now }
  end
end
