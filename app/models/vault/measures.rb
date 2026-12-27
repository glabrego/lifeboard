module Vault
  # Reads the numbers of an entry, for the charts. The lines have a fixed
  # format, by tag. When a line doesn't follow it, there are no numbers, and
  # the entry is still shown as it was written.
  class Measures
    WORKOUT = %r{\[(?<activity>[^\]]+)\]\(https://www\.strava\.com/activities/\d+\)(?<rest>.*)}
    KINDS = { /\APedal/ => "ride", /\A(Caminh|Fiz uma trilha)/ => "walk", /\ACorri/ => "run", /\ANad/ => "swim" }.freeze
    DISTANCE = %r{(?<![\d,])(\d+(?:,\d+)?) (km|m)\b(?!/h| de elevação)}
    DURATION = /\b(?:em|por) (?:(?<h>\d+)h(?<m>\d{2})?|(?<min>\d+) min)\b/

    LITERS = /(?<![\d,])(\d+(?:,\d+)?) L de /
    COST = %r{R\$ ([\d.]+(?:,\d+)?) \(R\$ ([\d,]+)/L}
    ODOMETER = /([\d.]+) km no painel/
    CONSUMPTION = %r{([\d,]+) km/L}

    READING = /\A(?:Comecei a (?:re)?ler|Voltei à (?:re)?leitura|Retomei a (?:re)?leitura|Parei a (?:re)?leitura|Li até|(?<finished>Terminei))\b/
    BOOK = /\[\[([^\]|]+)/

    def initialize(text, tags)
      @text = text.lines.first.to_s
      @tags = tags
    end

    def to_h = { workout:, fill_up:, reading: }.compact

    private
      def workout
        return unless @tags.include?("esporte") && (match = @text.match(WORKOUT))

        distance, unit = match[:rest].match(DISTANCE)&.captures
        {
          kind: KINDS.find { |pattern, _| match[:activity].match?(pattern) }&.last || "other",
          distance_m: distance && (number(distance) * (unit == "km" ? 1000 : 1)).to_i,
          duration_s: match[:rest].match(DURATION)&.then { |time| ((time[:h].to_i * 60) + (time[:m] || time[:min]).to_i) * 60 }
        }
      end

      def fill_up
        return unless @tags.include?("carro") && (liters = @text[LITERS, 1])

        total, price = @text.match(COST)&.captures
        {
          liters: number(liters), total: total && number(total), price_per_liter: price && number(price),
          odometer_km: @text[ODOMETER, 1]&.then { |km| number(km).to_i }, km_per_liter: @text[CONSUMPTION, 1]&.then { |value| number(value) }
        }
      end

      def reading
        return unless @tags.include?("leitura") && (match = @text.match(READING)) && (book = @text[BOOK, 1])

        percent = match[:finished] ? 100 : (@text[/\bem (\d+)%/, 1] || @text[/(\d+)%/, 1] || 0).to_i
        { book: book.strip, percent:, minutes: @text[/: li (.+)/, 1]&.then { |rest| minutes(rest) } }
      end

      def minutes(text)
        time = "em #{text}".match(DURATION)
        (time[:h].to_i * 60) + (time[:m] || time[:min]).to_i if time
      end

      # "100.130" and "6,57".
      def number(text) = BigDecimal(text.delete(".").tr(",", "."))
  end
end
