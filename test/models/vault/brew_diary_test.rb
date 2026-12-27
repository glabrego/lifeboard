require "test_helper"

class Vault::BrewDiaryTest < ActiveSupport::TestCase
  setup { @diary = Vault::BrewDiary.new(DIARIES.join(IMAGINARIO).read) }

  test "reads the coffee and its details without the links" do
    coffee = @diary.coffee

    assert_equal [ "Café Imaginário", "Torra Fictícia", nil ], coffee.values_at(:name, :roaster, :package)
    assert_equal "Fazenda Exemplo (a mesma do Serra de Papel)", coffee[:details]["Origem"]
    assert_equal "chocolate e laranja", coffee[:details]["Perfil sensorial"]
  end

  test "reads a complete brew" do
    brew = @diary.brews.first

    assert_equal Date.new(2030, 1, 2), brew[:brewed_on]
    assert_equal [ "V60", 78, 18.0, 195, 300, 92 ],
                 brew.values_at(:brew_method, :clicks, :dose_g, :duration_s, :water_ml, :temperature_c)
    assert_nil brew[:yield_g]
  end

  test "keeps unclear values as text and leaves their numbers empty" do
    _, cut, mixed, espresso = @diary.brews

    assert_equal [ "3:05 (cortada, com água no coador)", nil ], cut.values_at(:duration, :duration_s)
    assert_equal "Doce e limpo", cut[:result]
    assert_equal [ nil, 14.6, 165, nil ], mixed.values_at(:clicks, :dose_g, :duration_s, :temperature_c)
    assert_equal "Igual ao Serra de Papel", mixed[:result]
    assert_equal [ 33, 10, 38.0, nil ], espresso.values_at(:clicks, :duration_s, :yield_g, :setup)
  end

  test "reports rows it can't read instead of ignoring them" do
    diary = Vault::BrewDiary.new(DIARIES.join(SERRA).read)

    assert_equal "2º pacote", diary.coffee[:package]
    assert_equal 1, diary.brews.size
    assert_equal [ "9 colunas em vez de 10" ], diary.problems.pluck("reason")
  end

  test "isn't readable without its title or table" do
    assert_not Vault::BrewDiary.new("# Outra coisa\n\n## Tabela de extrações\n\nNada ainda.\n").readable?
  end
end
