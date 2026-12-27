require "test_helper"

class LifeboardTest < ActiveSupport::TestCase
  test "refuses a data directory inside the project, even through a symlink" do
    Dir.mktmpdir do |dir|
      project = File.join(dir, "project")
      FileUtils.mkdir_p(project)
      FileUtils.ln_s(project, File.join(dir, "shortcut"))

      [ "project", "project/storage", "shortcut/data" ].each do |path|
        assert_raises(Lifeboard::Paths::InsideProject, path) do
          Lifeboard::Paths.ensure_outside!(File.join(dir, path), project:)
        end
      end
      assert Lifeboard::Paths.ensure_outside!(File.join(dir, "project-data"), project:)
    end
  end

  test "derives a different and stable key for each purpose" do
    root = "ab" * 32
    one = Lifeboard::RootKey.derive("one", from: root)

    assert_match(/\A\h{64}\z/, one)
    assert_equal one, Lifeboard::RootKey.derive("one", from: root)
    assert_not_equal one, Lifeboard::RootKey.derive("two", from: root)
  end

  test "refuses a root key that is missing, malformed or readable by others" do
    Dir.mktmpdir do |dir|
      path = File.join(dir, "root_key")
      assert_raises(Lifeboard::RootKey::Invalid) { Lifeboard::RootKey.read(path) }

      File.write(path, "short", perm: 0o600)
      assert_raises(Lifeboard::RootKey::Invalid) { Lifeboard::RootKey.read(path) }

      File.write(path, "ab" * 32)
      assert_equal "ab" * 32, Lifeboard::RootKey.read(path)

      File.chmod(0o644, path)
      assert_raises(Lifeboard::RootKey::Invalid) { Lifeboard::RootKey.read(path) }
    end
  end
end
