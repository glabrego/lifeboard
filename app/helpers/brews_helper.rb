module BrewsHelper
  # Fits a phone without scrolling, so the latest brew is always in sight.
  CHART = { width: 340, margin: 20, max_step: 58, label: 40, top: 26, height: 56 }.freeze

  def brew_numbers(brew)
    grind = brew.clicks ? "#{brew.clicks} cliques" : brew.grind
    [ grind, brew.duration, quantity(brew.dose_g, "g"), quantity(brew.water_ml, "ml"),
      quantity(brew.temperature_c, "°C") ].compact_blank.join("\u00A0· ")
  end

  # How the grind changed from one brew to the next, with the time each took.
  def grind_chart(brews)
    points = chart_points(brews.select(&:clicks))
    return if points.size < 2

    labels_every = CHART[:label].fdiv(points[1][:x] - points[0][:x]).ceil
    tag.svg(viewBox: "0 0 #{CHART[:width]} 112", role: "img", class: "chart",
            aria: { label: "Cliques por extração: #{points.map { |point| point[:brew].clicks }.join(", ")}" }) do
      safe_join([ tag.polyline(points: points.map { |point| "#{point[:x]},#{point[:y]}" }.join(" ")),
                  *points.map.with_index(1) do |point, i|
                    chart_point(point, last: i == points.size, dated: ((points.size - i) % labels_every).zero?)
                  end ])
    end
  end

  private
    def chart_points(brews)
      low, high = brews.map(&:clicks).minmax
      step = [ (CHART[:width] - 2.0 * CHART[:margin]) / [ brews.size - 1, 1 ].max, CHART[:max_step] ].min
      brews.map.with_index do |brew, i|
        ratio = low == high ? 0.5 : (brew.clicks - low).fdiv(high - low)
        { brew:, x: (CHART[:margin] + i * step).round(1), y: (CHART[:top] + (1 - ratio) * CHART[:height]).round(1) }
      end
    end

    def chart_point(point, last:, dated:)
      brew, x, y = point.values_at(:brew, :x, :y)
      safe_join([ tag.circle(cx: x, cy: y, r: 3.5, class: ("last" if last)),
                  tag.text(brew.clicks, x:, y: y - 10, class: "value"),
                  (tag.text(l(brew.brewed_on, format: :short), x:, y: 108) if dated) ].compact)
    end
end
