require "test_helper"

class Vault::DailyLogTest < ActiveSupport::TestCase
  test "keeps the order of the note, and the text as it was written" do
    entries = log("2030-01-10").entries

    assert_equal %w[ 08:12 09:30 08:50 18:00 ], entries.pluck(:time)
    assert_equal "Fui na [[Padaria de Papel]] com o [[Fulano de Tal|Fulano]] #log/compras", entries[1][:text]
    assert_equal [ 0, 2, 0, 1 ], entries.map { |entry| entry[:cards].size }
  end

  test "reads places and photos" do
    place, photo = log("2030-01-10").entries[1][:cards]

    assert_equal({
      kind: "place", title: "Padaria de Papel, Vila Inventada", subtitle: "📍 Rua Um, 1 · Centro",
      url: "https://www.google.com/maps/search/?api=1&query=0,0", note: "Pão francês: R$ 5,00.", collapsed: false, about: nil, rating: nil,
      images: [
        { name: "padaria-de-papel-gmaps.png", position: 1, theme: "light" },
        { name: "padaria-de-papel-gmaps-dark.png", position: 1, theme: "dark" }
      ]
    }, place)
    assert_equal [ "photo", nil, nil, "O pão · [[2030-01-10 Pão.jpg|original]]" ], photo.values_at(:kind, :subtitle, :url, :note)
    assert_equal [ { name: "2030-01-10 Pão.jpg", copy: "2030-01-10 Pão (card).jpg", position: 1, theme: nil } ], photo[:images]
  end

  test "reads routes and cards that start closed" do
    route = log("2030-01-10").entries.last[:cards].sole

    assert_equal [ "route", "🚶 5,0 km · 50 min", "https://www.strava.com/activities/1", true ],
      route.values_at(:kind, :subtitle, :url, :collapsed)
  end

  test "puts each photo of a card in its own position" do
    card = Vault::DailyLog.new("## Log\n- 10:00 — A\n  > [!photo] B\n  > ![[1.jpg]]![[2.jpg]] ![[3.jpg|200]]\n").entries.sole[:cards].sole

    assert_equal [ [ 1, nil ], [ 2, nil ], [ 3, nil ] ], card[:images].map { |image| image.values_at(:position, :theme) }
    assert_nil card[:note]
  end

  test "takes the photos as they were, when there is one for each copy" do
    images = ->(links) { Vault::DailyLog.new("## Log\n- 10:00 — A\n  > [!photo] B\n  > ![[1 (card).jpg]]![[2 (card).jpg]]\n  >\n  > C #{links}\n").entries.sole[:cards].sole[:images].pluck(:name, :copy) }

    assert_equal [ [ "1.HEIC", "1 (card).jpg" ], [ "2.jpeg", "2 (card).jpg" ] ], images.("· originais: [[1.HEIC|1]] [[2.jpeg|2]]")
    assert_equal [ [ "1 (card).jpg", nil ], [ "2 (card).jpg", nil ] ], images.("· [[1.HEIC|original]], na [[Padaria de Papel]]")
  end

  test "reads a review, with the cover once" do
    review = ->(list) do
      Vault::DailyLog.new(<<~NOTE).entries.sole[:cards].sole
        ## Log
        - 10:00 — Vi [[Um Filme]] #log/lazer
          > [!review] Um Filme
          > ![[capa.jpg|fundo]]![[capa.jpg|capa]]
          >
          > 2030-01-10 · Filme
          >
          > 2029, Fulana de Tal
          >
          > A [[Beltrana]] gostou mais do que eu.
          >
          > De novo, só no cinema.
          >
          #{list.map { |choice| "> - #{choice}" }.join("\n  ")}
      NOTE
    end
    card = review.([ "Não gostei", "Razoável", "**Gostei**", "Amei" ])

    assert_equal({
      kind: "review", title: "Um Filme", subtitle: "2029, Fulana de Tal", url: nil,
      note: "A [[Beltrana]] gostou mais do que eu.\nDe novo, só no cinema.", collapsed: false,
      images: [ { name: "capa.jpg", position: 1, theme: nil } ], about: "Filme", rating: "liked"
    }, card)
    assert_nil review.([ "Não gostei", "Razoável", "Gostei", "Amei" ])[:rating]
    assert_nil review.([ "Ruim", "**Bom**" ])[:rating], "another scale says nothing here"
  end

  test "keeps lists and code in the text of the entry above" do
    log = log("2030-01-09")
    first, second = log.entries

    assert_equal 2, log.entries.size
    assert_equal [ nil, "11:35" ], [ first[:time], second[:time] ]
    assert_equal "#til Como listar arquivos com `ls -la`:\n```bash\nls -la\n  # recuado\n```\nTexto solto depois do código", first[:text]
    assert_equal 3, second[:text].lines.size
    assert_equal "Vila Inventada, Brasil 11°C-18°C 🌦️", log.weather
  end

  test "only counts as tags the ones of the log" do
    tags = ->(text) { Vault::DailyLog.new("## Log\n- 10:00 — #{text}").entries.sole[:tags] }

    assert_equal %w[ cafe viagem ], tags.("Café #log/cafe #log/viagem")
    assert_empty tags.("#meeting em #canal, com `#log/cafe` e a#log/cafe")
  end

  test "knows a day without a log from one with an empty log" do
    assert_not Vault::DailyLog.new("## Diário\n\nTexto").found?
    assert Vault::DailyLog.new("## Log").found?
    assert_empty Vault::DailyLog.new("## Log\n\n## Diário\n").entries
  end

  private
    def log(date) = Vault::DailyLog.new(Rails.root.join("test/fixtures/vault/Journal/2030/01/#{date}.md").read)
end
