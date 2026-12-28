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

  test "ends in a whole word" do
    preview = Preview.of("palavra " * 1000)
    assert_operator preview.size, :<=, 150
    assert_match(/palavra…\z/, preview)
  end
end
