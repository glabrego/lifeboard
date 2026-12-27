require "test_helper"

class Vault::ReaderTest < ActiveSupport::TestCase
  test "reads every diary once and then only what changed" do
    with_vault do |vault|
      assert_equal 8, read_vault(vault).size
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

  test "reads only the days with a log" do
    read_vault

    assert_equal %w[ 2030-01-09 2030-01-10 ], Day.order(:date).pluck(:date).map(&:iso8601)
    assert_equal %w[ cafe compras esporte trabalho ], LogEntryTag.order(:name).pluck(:name)
    assert_equal 3, Image.count
    assert Image.all.all? { |image| Image.file(image.digest).file? }
    assert_equal [ 960, 480 ], Image.find_by!(path: "_Attachments/padaria-de-papel-gmaps.png").then { |image| [ image.width, image.height ] }
  end

  test "reads a day again when one of its images arrives" do
    with_vault do |vault|
      read_vault(vault)
      image = vault.join("_Attachments/imagem-que-nao-existe.png")
      images = -> { LogCard.find_by!(kind: "route").card_images.count }

      image.write("half")
      assert_equal 1, read_vault(vault).size
      assert_equal 0, images.call

      FileUtils.cp(vault.join("_Attachments/padaria-de-papel-gmaps.png"), image)
      assert_equal 1, read_vault(vault).size
      assert_equal 1, images.call
      assert_empty read_vault(vault)
    end
  end

  test "sends the entry again, and deletes the old copy, when an image is replaced" do
    with_vault do |vault|
      read_vault(vault)
      last_change = Change.maximum(:id)
      image = Image.find_by!(path: "_Attachments/padaria-de-papel-gmaps.png")
      FileUtils.cp(vault.join("_Attachments/Fotos/2030-01-10 Pão (card).jpg"), vault.join(image.path))
      read_vault(vault)

      old = image.digest
      assert_not_equal old, image.reload.digest
      assert_not Image.file(old).file?
      assert_equal [ LogEntry.find_by!(time: "09:30").id ], Change.where(id: (last_change + 1)..).pluck(:record_id)
    end
  end

  test "removes a day without its log, but not when the file is empty" do
    with_vault do |vault|
      read_vault(vault)
      note = vault.join("Journal/2030/01/2030-01-10.md")

      note.write("")
      read_vault(vault)
      assert_equal 2, Day.count

      note.write("## Diário\n")
      read_vault(vault)
      assert_equal [ 1, 2, 0 ], [ Day, LogEntry, Image ].map(&:count)
    end
  end

  test "keeps nothing about notes that aren't areas or projects" do
    with_vault do |vault|
      read_vault(vault)
      assert_equal %w[ Casa Site\ novo Trabalho ], Project.order(:name).pluck(:name)
      assert_not Note.exists?(path: "References/Fulano de Tal.md")

      note = vault.join("References/Casa.md")
      text = note.read
      note.write("") # A sync problem.
      read_vault(vault)
      assert Project.exists?(name: "Casa")

      note.write(text.sub("type: area", "type: note"))
      read_vault(vault)
      assert_equal [ 2, 2 ], [ Project.count, Task.count ]
    end
  end

  test "knows the days in which the note leaves out tasks of work" do
    with_vault do |vault|
      note = vault.join("Journal/2030/01/2030-01-10.md")
      note.write(note.read.sub("## Log", "```tasks\nnot done\n# folga: sem tarefas de trabalho\n```\n\n## Log"))
      read_vault(vault)

      assert_equal [ false, true ], Day.order(:date).pluck(:day_off)
    end
  end
end
