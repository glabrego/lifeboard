require "test_helper"

class PagesTest < ActionDispatch::IntegrationTest
  test "every page works before anything was read" do
    [ root_path, coffees_path, device_path, offline_copy_path ].each do |path|
      get path
      assert_response :success, path
    end
  end

  test "home counts the brews of the last 14 days" do
    read_vault
    travel_to Time.zone.local(2030, 1, 16, 12) do
      get root_path
    end

    assert_select "h1", "Quarta-feira, 16 de janeiro"
    assert_select ".figure", /\A4\s+extrações/
    assert_select ".days i", 4
    assert_select ".about", /V60 com o Serra de Papel, 2º pacote/
  end

  test "coffee pages show the brews and what couldn't be read" do
    read_vault
    get coffees_path
    assert_select ".brews li", 5
    assert_select ".about", /1 linha da tabela não pôde ser lida/

    get coffee_path(Coffee.find_by!(name: "Serra de Papel"))
    assert_select ".notice.shown", /9 colunas em vez de 10/
    assert_select "a[href^='obsidian://open?file=Notes%2F2030-01-10']"

    get coffee_path(Coffee.find_by!(name: "Café Imaginário"))
    assert_select ".chart circle", 2
    assert_equal %w[ 78 02/01 80 03/01 ], css_select(".chart text").map(&:text)
    assert_select ".numbers", /80 cliques[[:space:]]· 3:05 \(cortada/
  end

  test "pages say when the vault can't be read" do
    read_vault
    Source.vault.record_failure(RuntimeError.new("private/path"))
    get root_path

    assert_select ".notice.shown", /Não consegui ler o vault/
    assert_no_match "private/path", response.body
  end
end
