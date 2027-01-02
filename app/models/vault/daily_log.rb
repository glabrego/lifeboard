module Vault
  # Reads the "Log" section of a daily note: one entry per bullet, in the order
  # of the note, with the cards written under it. The text keeps its Markdown.
  class DailyLog
    # Raise it when the result for the same note changes.
    VERSION = 4
    PATTERN = "Journal/[0-9][0-9][0-9][0-9]/[0-9][0-9]/*.md"
    SECTION = /^## (?:📝 )?Log[ \t]*$\n?(.*?)(?=^## |\z)/m
    WEATHER = /\A---\n.*?^weather: *"?(.*?)"? *$.*?^---$/m
    # Written in the queries of the note when it leaves out tasks of work.
    DAY_OFF = /^```tasks\n(?:(?!```).*\n)*?# folga\b/
    CARD = /\A\s*>\s*\[!(#{LogCard::KINDS.join("|")})(?:\|[^\]]*)?\]([-+]?)\s*(.*)\z/
    EMBED = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/
    # The photo as it was taken, linked under the one that was made for the note.
    ORIGINAL = /(?<!!)\[\[([^\]|]+\.(?:png|jpe?g|webp|gif|heic))(?:\|[^\]]*)?\]\]/i
    # "2030-01-10 · Filme"
    REVIEWED = /\A\d{4}-\d\d-\d\d · (.+)\z/
    CHOICE = /\A[-*] (.+)\z/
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

    def image_names = entries.flat_map { |entry| entry[:cards].flat_map { |card| card[:images].flat_map { |image| image.values_at(:name, :copy) } } }.compact.uniq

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
        return finish_review(card, lines) if card[:kind] == "review"

        # The address of a place or the numbers of a route, with a link.
        linked = lines.find { |line| line.match?(WEB_LINK) } unless card[:kind] == "photo"
        {
          kind: card[:kind], title: card[:title], subtitle: linked&.gsub(WEB_LINK, '\1'), url: linked && linked[WEB_LINK, 2],
          note: (lines - [ linked ]).join("\n").presence, collapsed: card[:collapsed],
          images: card[:kind] == "photo" ? photos(card) : images(embeds(card)), about: nil, rating: nil
        }
      end

      # The date and what it is, who made it, what he thought, and the four ratings with
      # his in bold. The cover comes twice, because Obsidian also draws it behind the card.
      def finish_review(card, lines)
        choices, lines = lines.partition { |line| line.match?(CHOICE) }
        about = lines.first&.slice(REVIEWED, 1)
        lines.shift if about
        chosen = choices.index { |line| line[CHOICE, 1].match?(/\A\*\*.+\*\*\z/) } if choices.size == LogCard::RATINGS.size
        {
          kind: card[:kind], title: card[:title], subtitle: lines.shift, url: nil, note: lines.join("\n").presence,
          collapsed: card[:collapsed], images: images(embeds(card).uniq), about:, rating: chosen && LogCard::RATINGS[chosen]
        }
      end

      def embeds(card) = card[:lines].join.scan(EMBED).flatten.map(&:strip)

      # The copies made for Obsidian are square, with blurred sides. The devices get the
      # photo as it was taken, and the copy only when that can't be read.
      def photos(card)
        copies, originals = embeds(card), card[:lines].join.scan(ORIGINAL).flatten.map(&:strip)
        return images(copies) unless copies.size == originals.size

        originals.zip(copies).map.with_index(1) { |(name, copy), position| { name:, copy:, position:, theme: nil } }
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
