require "test_helper"

class Vault::ReaderTest < ActiveSupport::TestCase
  test "reads every diary once and then only what changed" do
    with_vault do |vault|
      assert_equal 2, read_vault(vault).size
      assert_equal [ 2, 5 ], [ Coffee.count, Brew.count ]
      assert_empty read_vault(vault)

      coffee = Coffee.find_by!(name: "Café Imaginário")
      diary = vault.join("Notes", IMAGINARIO)
      diary.write(diary.read.sub("Um pouco amargo", "Amargo"))

      assert_equal [ "Notes/#{IMAGINARIO}" ], read_vault(vault)
      assert_equal "Amargo", coffee.reload.brews.first.result
      assert_equal 5, Brew.count
    end
  end

  test "removes the data of a deleted diary" do
    with_vault do |vault|
      read_vault(vault)
      vault.join("Notes", SERRA).delete
      read_vault(vault)

      assert_equal [ "Café Imaginário" ], Coffee.pluck(:name)
    end
  end

  test "keeps the last data when a diary becomes unreadable" do
    with_vault do |vault|
      read_vault(vault)
      vault.join("Notes", SERRA).write("")
      read_vault(vault)

      assert_equal 2, Coffee.count
      assert_equal 2, Note.find_by!(path: "Notes/#{SERRA}").problems.size
    end
  end

  test "keeps everything and records the failure when the vault is gone" do
    read_vault
    vault_path = Rails.configuration.x.vault_path
    Rails.configuration.x.vault_path = Pathname("/nowhere")
    ReadVaultJob.perform_now

    assert_equal 2, Coffee.count
    assert Source.vault.failing?
    assert Source.vault.read_at

    Rails.configuration.x.vault_path = vault_path
    ReadVaultJob.perform_now
    assert_not Source.vault.failing?
  ensure
    Rails.configuration.x.vault_path = vault_path
  end
end
