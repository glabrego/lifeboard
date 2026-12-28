require "test_helper"

class Vault::NoteFileTest < ActiveSupport::TestCase
  PATH = "References/Casa.md"

  test "replaces the note, with its permissions, and leaves nothing behind" do
    with_vault do |vault|
      note = vault.join(PATH)
      created = note.birthtime
      files = vault.glob("**/*", File::FNM_DOTMATCH).sort
      [ 0o644, 0o600, 0o664 ].each do |mode|
        note.chmod(mode)
        in_umask(0o077) { replace(vault) { |text| "#{text}mais\r\n" } }
        assert_equal mode, note.stat.mode & 0o777
      end

      assert note.binread.end_with?("mais\r\n" * 3)
      # Only a Mac can keep it.
      assert_equal created, note.birthtime if RUBY_PLATFORM.include?("darwin")
      assert_equal files, vault.glob("**/*", File::FNM_DOTMATCH).sort
      assert_empty Rails.configuration.x.drafts_path.children
    end
  end

  test "writes in place when the note is on another volume" do
    with_vault do |vault|
      inode = vault.join(PATH).stat.ino
      on_another_volume do
        replace(vault) { |text| "#{text}mais" }
        assert vault.join(PATH).read.end_with?("```\nmais")
        replace(vault) { |text| text.delete_suffix("mais") }
        assert_equal fixture, vault.join(PATH).binread
      end
      assert_equal inode, vault.join(PATH).stat.ino
    end
  end

  test "refuses when the note changed after it was read" do
    [ ->(&block) { block.call }, method(:on_another_volume) ].each do |volume|
      with_vault do |vault|
        other = "#{fixture}Escrito por outro\n".b
        volume.call { assert_refused(:changed_in_vault) { replace(vault) { |text| vault.join(PATH).binwrite(other); "#{text}mais" } } }
        assert_equal other, vault.join(PATH).binread
      end
    end
  end

  test "never creates a note" do
    with_vault do |vault|
      assert_refused(:changed_in_vault) { file(vault, "References/Outra.md").read }
      assert_refused(:changed_in_vault) { replace(vault) { |text| vault.join(PATH).delete; text } }
      assert_not vault.join(PATH).exist?
    end
  end

  test "only opens notes of areas and projects, inside the vault" do
    with_vault do |vault|
      Dir.mktmpdir do |outside|
        Pathname(outside).join("Fora.md").binwrite(fixture)
        vault.join("Notes/Casa.md").binwrite(fixture)
        vault.join("References/Fora.md").make_symlink("#{outside}/Fora.md")
        vault.join("References/Dentro.md").make_symlink("Casa.md")
        vault.join("References/Pasta.md").mkdir

        [ "Notes/Casa.md", "../#{File.basename(outside)}/Fora.md", "References/../Notes/Casa.md", "#{outside}/Fora.md",
          "References/Fora.md", "References/Pasta.md", "References/Fulano de Tal.md" ].each do |path|
          assert_refused(:changed_in_vault, path) { file(vault, path).read }
        end

        # A link to another note inside is followed, and is still a link.
        replace(vault, "References/Dentro.md") { |text| "#{text}mais" }
        assert vault.join("References/Dentro.md").symlink?
        assert vault.join(PATH).binread.end_with?("mais")
      end
    end
  end

  test "doesn't change a note that is empty, protected or not text" do
    with_vault do |vault|
      note = vault.join(PATH)
      note.chmod(0o444)
      assert_refused(:vault_unavailable) { file(vault).read }
      note.chmod(0o644)
      [ "", "---\ntype: area\n---\n\xFF" ].each do |text|
        note.binwrite(text)
        assert_refused(:changed_in_vault) { file(vault).read }
      end
    end
  end

  private
    def fixture = Rails.root.join("test/fixtures/vault", PATH).binread
    def file(vault, path = PATH) = Vault::NoteFile.new(vault, path)

    def replace(vault, path = PATH)
      note = file(vault, path)
      before = note.read
      note.replace(before, yield(before))
    end

    def assert_refused(code, message = nil, &)
      assert_equal code, assert_raises(Vault::Refused, *message, &).code, message
    end

    def in_umask(mask)
      previous = File.umask(mask)
      yield
    ensure
      File.umask(previous)
    end

    def on_another_volume
      rename = File.method(:rename)
      File.define_singleton_method(:rename) { |*| raise Errno::EXDEV }
      yield
    ensure
      File.define_singleton_method(:rename, rename)
    end
end
