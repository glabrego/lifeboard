module Vault
  # Reads a coffee brew diary: the coffee in the title, its details, and the
  # table of brews. Text that isn't a clear number stays as text, and its
  # numeric field stays empty.
  class BrewDiary
    VERSION = 1
    PATTERN = "Notes/*diario-extracao*.md"
    TITLE = /^# Diário de extração: (?<name>.+?)(?: \((?<roaster>[^()]+)\))?(?:, (?<package>.+))?$/
    HEADING = "## Tabela de extrações"

    attr_reader :problems, :brews

    def initialize(text)
      @text = text
      @title = text.match(TITLE)
      @table = Table.new(text, heading: HEADING)
      @problems = @table.problems.dup
      @problems << { "reason" => "título fora do formato esperado" } unless @title
      @problems << { "reason" => "tabela de extrações não encontrada" } unless @table.found?
      @brews = @table.rows.filter_map { |row| brew(row) }
    end

    def readable? = @title.present? && @table.found?

    def coffee
      { name: @title[:name].strip, roaster: @title[:roaster], package: @title[:package], details: }
    end

    private
      def details
        section = @text[/^## O café\n(.*?)(?=^## |\z)/m, 1].to_s
        section.scan(/^- \*\*(.+?):\*\* (.+)$/).to_h do |label, value|
          [ label, value.gsub(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/, '\1').gsub(/\[([^\]]*)\]\([^)]*\)/, '\1').strip ]
        end
      end

      def brew(row)
        cells = row.cells.transform_values { |value| value unless value.in?([ "", "-" ]) }
        brewed_on = date(cells["Data da extração"])
        method = cells["Método de extração"]
        if brewed_on.nil? || method.nil?
          @problems << { "line" => row.line, "reason" => "sem data ou método" }
          return
        end

        setup, grind, duration, ratio = cells.values_at("Setup", "Moagem", "Tempo de extração", "Ratio (café:água)")
        {
          brewed_on:, brew_method: method, grinder: cells["Moedor"], setup:, grind:, clicks: clicks(grind),
          dose_g: number(cells["Dose (g)"]), duration:, duration_s: seconds(duration),
          yield_g: number(cells["Rendimento (g)"]), ratio:, water_ml: ratio.to_s[/\((\d+) ml/, 1]&.to_i,
          temperature_c: temperature(setup), result: cells["Resultado na xícara"]
        }
      end

      def date(text)
        Date.strptime(text.to_s, "%d/%m/%Y")
      rescue Date::Error
        nil
      end

      # "78 cliques (0.7.8)", or only the dial position: 0.7.8 is 78 clicks.
      def clicks(text)
        case text
        when /\A(\d+) cliques\b/ then $1.to_i
        when /\A(\d)\.(\d)\.(\d)\z/ then ($1 + $2 + $3).to_i
        end
      end

      # A brew stopped halfway has a time, but not one to compare with others.
      def seconds(text)
        return if text.nil? || text.include?("cortad")

        case text
        when /\A~?(\d+):(\d{2})\b/ then $1.to_i * 60 + $2.to_i
        when /\A~?(\d+) s\z/ then $1.to_i
        end
      end

      def temperature(text)
        text[/(\d{2,3}) °C/, 1]&.to_i unless text.nil? || text.include?("sem controle") || text.include?("não medida")
      end

      def number(text)
        text.tr(",", ".").to_f if text&.match?(/\A\d+(,\d+)?\z/)
      end
  end
end
