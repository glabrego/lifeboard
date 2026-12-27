module Vault
  # Reads the "Log" section of a daily note: one entry per bullet, in the order
  # of the note, with the cards written under it. The text keeps its Markdown.
  class DailyLog
    # Raise it when the result for the same note changes.
    VERSION = 3
    PATTERN = "Journal/[0-9][0-9][0-9][0-9]/[0-9][0-9]/*.md"
    SECTION = /^## (?:📝 )?Log[ \t]*$\n?(.*?)(?=^## |\z)/m
    WEATHER = /\A---\n.*?^weather: *"?(.*?)"? *$.*?^---$/m
    # Written in the queries of the note when it leaves out tasks of work.
    DAY_OFF = /^```tasks\n(?:(?!```).*\n)*?# folga\b/
    CARD = /\A\s*>\s*\[!(#{LogCard::KINDS.join("|")})(?:\|[^\]]*)?\]([-+]?)\s*(.*)\z/
    EMBED = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/
    WEB_LINK = %r{\[([^\]]+)\]\((https?://(?:[^\s()]|\([^\s()]*\))+)\)}
    TAG = %r{(?<![^\s(])#log/([\w-]+)}

    attr_reader :entries

    def initialize(text)
      @text = text
      @section = text[SECTION, 1]
      @entries = []
      @section.to_s.each_line(chomp: true) { |line| read(line) }
      @entries.each { |entry| finish(entry) }
    end

    def found? = !@section.nil?

    def weather = @text[WEATHER, 1].presence

    def day_off? = @text.match?(DAY_OFF)

    def image_names = entries.flat_map { |entry| entry[:cards].flat_map { |card| card[:images].pluck(:name) } }.uniq

    private
      def read(line)
        if @code
          add(line)
          @code = false if line.match?(/\A\s*```/)
        elsif line.match?(/\A\s*```/)
          @code = true
          add(line)
        elsif (match = line.match(CARD))
          start_card(*match.captures)
        elsif @card && line.match?(/\A\s*>/)
          @card[:lines] << line.sub(/\A\s*>\s?/, "").strip
        elsif line.blank?
          @card = nil
        elsif (match = line.match(/\A[-*] (?:(\d\d:\d\d) — )?(.*)\z/))
          start_entry(*match.captures)
        else
          add(line)
        end
      end

      def start_entry(time, text)
        @card = nil
        @entries << { time:, text: +text, cards: [] }
      end

      # Lists, code and loose text belong to the entry above.
      def add(line)
        return start_entry(nil, line) if @entries.empty?

        @card = nil
        @entries.last[:text] << "\n" << line
      end

      def start_card(kind, fold, title)
        start_entry(nil, "") if @entries.empty?
        @card = { kind:, title:, collapsed: fold == "-", lines: [] }
        @entries.last[:cards] << @card
      end

      def finish(entry)
        entry[:text] = entry[:text].rstrip
        entry[:tags] = entry[:text].gsub(/```.*?```|`[^`]*`/m, "").scan(TAG).flatten.uniq
        entry[:cards].map! { |card| finish_card(card) }
        entry[:measures] = Measures.new(entry[:text], entry[:tags]).to_h
      end

      def finish_card(card)
        lines = card[:lines].map { |line| line.gsub(EMBED, "").strip }.compact_blank
        # The address of a place or the numbers of a route, with a link.
        linked = lines.find { |line| line.match?(WEB_LINK) } unless card[:kind] == "photo"
        {
          kind: card[:kind], title: card[:title], subtitle: linked&.gsub(WEB_LINK, '\1'), url: linked && linked[WEB_LINK, 2],
          note: (lines - [ linked ]).join("\n").presence, collapsed: card[:collapsed],
          images: images(card[:lines].join.scan(EMBED).flatten.map(&:strip))
        }
      end

      # "map-dark.png" after "map.png" is the same image for the dark theme.
      def images(names)
        names.each_with_object([]) do |name, images|
          light = images.last
          if light && name == light[:name].sub(/(\.\w+)\z/, '-dark\1')
            light[:theme] = "light"
            images << { name:, position: light[:position], theme: "dark" }
          else
            images << { name:, position: (light ? light[:position] : 0) + 1, theme: nil }
          end
        end
      end
  end
end
