require "test_helper"
require "open3"

class BackupScriptsTest < ActiveSupport::TestCase
  KEY = "ab" * 32

  setup { @dir = Pathname(Dir.mktmpdir) }
  teardown { @dir.rmtree }

  test "saves a pasted key once, and checks copies without showing it" do
    assert_match "saved", run_script("bin/root-key", "save", input: "  #{KEY}\n")
    assert_equal KEY, Lifeboard::RootKey.read(@dir.join("root_key"))

    assert_match "same key", run_script("bin/root-key", "check", input: "#{KEY}\n")
    assert_match "NOT the key", run_script("bin/root-key", "check", input: "#{"cd" * 32}\n", success: false)
    assert_match "Nothing changed", run_script("bin/root-key", "save", input: "#{"cd" * 32}\n", success: false)
    assert_equal KEY, Lifeboard::RootKey.read(@dir.join("root_key"))
  end

  test "refuses a pasted key that isn't one" do
    assert_match "Nothing saved", run_script("bin/root-key", "save", input: "short\n", success: false)
    assert_not @dir.join("root_key").exist?
  end

  test "restores a backup with a new identity and keeps the previous database" do
    create_database("production.sqlite3", "older")
    Backup.new(database: @dir.join("production.sqlite3"), folder: @dir.join("backups")).take(Date.new(2030, 1, 10))
    @dir.join("production.sqlite3").delete
    create_database("production.sqlite3", "newer")

    run_script("bin/restore", @dir.join("backups/lifeboard-2030-01-10.sqlite3.gz").to_s)
    assert_equal [ [ "title", "older" ] ], settings(@dir.join("production.sqlite3"))
    assert_equal [ [ "epoch", "one" ], [ "title", "newer" ] ], settings(@dir.glob("before-restore-*/production.sqlite3").sole)
  end

  test "a damaged backup changes nothing" do
    create_database("production.sqlite3", "current")
    @dir.join("bad.gz").binwrite("not a backup")
    run_script("bin/restore", @dir.join("bad.gz").to_s, success: false)
    assert_equal [ [ "epoch", "one" ], [ "title", "current" ] ], settings(@dir.join("production.sqlite3"))
  end

  private
    def run_script(*command, input: "", success: true)
      env = { "LIFEBOARD_CONFIG_DIR" => @dir.to_s, "LIFEBOARD_DATA_DIR" => @dir.to_s, "PORT" => "1" }
      output, status = Open3.capture2e(env, *command, stdin_data: input, chdir: Rails.root.to_s)
      assert_equal success, status.success?, output
      assert_no_match KEY, output
      output
    end

    def create_database(name, title)
      database = SQLite3::Database.new(@dir.join(name).to_s)
      database.execute("CREATE TABLE settings (name TEXT, value TEXT)")
      database.execute("INSERT INTO settings VALUES ('epoch', 'one'), ('title', ?)", [ title ])
    ensure
      database&.close
    end

    def settings(path)
      database = SQLite3::Database.new(path.to_s)
      database.execute("SELECT name, value FROM settings ORDER BY name")
    ensure
      database&.close
    end
end
