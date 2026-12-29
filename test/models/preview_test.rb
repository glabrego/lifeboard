require "test_helper"

class PreviewTest < ActiveSupport::TestCase
  test "has the words without the signs of Markdown" do
    {
      "**Pronto.** Veja:\n\n- [nota](https://example.com/a_b)\n- `código`" => "Pronto. Veja: nota código",
      "# Título\n> citação de *alguém*" => "Título citação de alguém",
      "Em [[Casa|minha casa]] e [[Trabalho]] ==hoje==" => "Em minha casa e Trabalho hoje",
      "```ruby\nputs 1\n```\nFeito" => "puts 1 Feito",
      "2 * 3 * 4, a_b_c e \\*nada\\*" => "2 * 3 * 4, a_b_c e *nada*",
      "**[Casa](https://example.com)** e **`x`**" => "Casa e x",
      "" => ""
    }.each { |text, preview| assert_equal preview, Preview.of(text) }
  end

  # The list of conversations is tested with the same ones, in conversations.test.ts.
  test "never shows what is covered" do
    JSON.parse(Rails.root.join("test/fixtures/spoilers.json").read).each { |text, preview| assert_equal preview, Preview.of(text), text }
  end

  test "covers a text that ends after the preview" do
    [ 140, 1500, 90_000 ].each do |size|
      assert_equal "Quem é? ▒▒▒", Preview.of("Quem é? ||#{"Sirius " * (size / 7)}||")
      assert_no_match(/Sirius/, Preview.of("#{"palavra " * 17}||#{"Sirius " * (size / 7)}||"))
    end
  end

  test "can be shorter, and leave out what is covered" do
    assert_equal "Quem é? Uma…", Preview.of("**Quem** é? ||Sirius|| Uma estrela", cover: " ", longest: 15)
  end

  test "ends in a whole word" do
    preview = Preview.of("palavra " * 1000)
    assert_operator preview.size, :<=, 150
    assert_match(/palavra…\z/, preview)
  end
end
