require "test_helper"

class Vault::MeasuresTest < ActiveSupport::TestCase
  STRAVA = "https://www.strava.com/activities/1"

  test "reads workouts" do
    assert_equal({ kind: "ride", distance_m: 16700, duration_s: 56 * 60 }, workout("[Pedalei](#{STRAVA}) 16,7 km com a [[Bicicleta]] em 56 min (17,9 km/h de média, máx. 42,9 km/h), 127 m de elevação"))
    assert_equal({ kind: "walk", distance_m: 10100, duration_s: 102 * 60 }, workout("[Caminhei](#{STRAVA}) 10,1 km em 1h42 (10:07/km), FC média 125 bpm"))
    assert_equal({ kind: "run", distance_m: 5000, duration_s: 36 * 60 }, workout("[Corri na esteira](#{STRAVA}) 5,0 km em 36 min (7:10/km)"))
    assert_equal({ kind: "swim", distance_m: 160, duration_s: 37 * 60 }, workout("[Nadei](#{STRAVA}) 160 m em 37 min"))
  end

  test "reads workouts without a distance" do
    assert_equal({ kind: "ride", distance_m: nil, duration_s: 32 * 60 }, workout("[Pedalei no rolo](#{STRAVA}) com a [[Bicicleta]] por 32 min, FC média 142 bpm"))
    assert_equal({ kind: "other", distance_m: nil, duration_s: 60 * 60 }, workout("[Joguei tênis de mesa](#{STRAVA}) por 1h00"))
  end

  test "an entry about sports without a workout has no numbers" do
    assert_nil workout("Cheguei no [[Parque]] pra caminhada de 5 km")
    assert_empty Vault::Measures.new("[Pedalei](#{STRAVA}) 16,7 km em 56 min", []).to_h
  end

  test "reads fill-ups" do
    assert_equal({ liters: d("41.7"), total: d("1274.76"), price_per_liter: d("6.59"), odometer_km: 100590, km_per_liter: d("11") },
      fill_up("Completei o tanque do [[Carro]] com ~41,7 L de gasolina aditivada, com 100.590 km no painel, R$ 1.274,76 (R$ 6,59/L, preço de memória); 460 km desde o último tanque cheio, ~11,0 km/L"))
    assert_equal({ liters: d("36.3"), total: d("250"), price_per_liter: d("6.89"), odometer_km: nil, km_per_liter: nil },
      fill_up("Abasteci o [[Carro]] com 36,3 L de gasolina, R$ 250 (R$ 6,89/L)"))
    assert_nil fill_up("O [[Carro]] bateu 100.000 km rodados")
  end

  test "reads how far a book is" do
    assert_equal({ book: "Um Livro", percent: 45, minutes: nil }, reading("Comecei a reler [[Um Livro]], da [[Autora]], no Kindle; já estou em 45% 📖"))
    assert_equal({ book: "Um Livro", percent: 51, minutes: 26 }, reading("Parei a leitura do [[Um Livro|livro]] em 51%: li 26 min (45% → 51%)"))
    assert_equal({ book: "Um Livro", percent: 52, minutes: 65 }, reading("Parei a leitura do [[Um Livro]] em 52%, com sono: li 1h05 (45% → 52%)"))
    assert_equal({ book: "Um Livro", percent: 56, minutes: nil }, reading("Retomei a releitura de [[Um Livro]], de onde tinha parado (56%)"))
    assert_equal({ book: "Um Livro", percent: 60, minutes: nil }, reading("Li até 60% do [[Um Livro]]"))
    assert_equal({ book: "Um Livro", percent: 0, minutes: nil }, reading("Comecei a ler [[Um Livro]]"))
    assert_equal({ book: "Um Livro", percent: 100, minutes: nil }, reading("Terminei de ler [[Um Livro]]"))
    assert_nil reading("Li no [site](https://example.com) sobre o [[Um App]]")
  end

  private
    def workout(text) = Vault::Measures.new(text, %w[ esporte ]).to_h[:workout]
    def fill_up(text) = Vault::Measures.new(text, %w[ carro ]).to_h[:fill_up]
    def reading(text) = Vault::Measures.new(text, %w[ leitura ]).to_h[:reading]
    def d(text) = BigDecimal(text)
end
