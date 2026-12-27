module Vault
  # The first Markdown table under a heading, as hashes keyed by column name.
  class Table
    Row = Data.define(:line, :cells)

    attr_reader :rows, :problems

    def initialize(text, heading:)
      @rows = []
      @problems = []
      parse(text.lines(chomp: true), heading)
    end

    def found? = @header.present?

    private
      def parse(lines, heading)
        start = lines.index { |line| line.strip == heading } or return
        first = (start + 1...lines.size).find { |i| lines[i].start_with?("|", "## ") }
        return if first.nil? || lines[first].start_with?("## ")

        @header = split(lines[first])
        lines.each_with_index.drop(first + 2).take_while { |line, _| line.start_with?("|") }.each do |line, index|
          cells = split(line)
          if cells.size == @header.size
            @rows << Row.new(line: index + 1, cells: @header.zip(cells).to_h)
          else
            @problems << { "line" => index + 1, "reason" => "#{cells.size} colunas em vez de #{@header.size}" }
          end
        end
      end

      # A "|" that is escaped or inside a [[link|label]] isn't a column border.
      def split(line)
        line.strip.delete_prefix("|").delete_suffix("|")
            .scan(/((?:\[\[.*?\]\]|\\\||[^|])*)(?:\||\z)/).flatten[0..-2]
            .map { |cell| plain(cell) }
      end

      def plain(cell)
        cell.gsub(/\[\[(?:[^\]|]*\\?\|)?([^\]]*)\]\]/, '\1').gsub("\\|", "|").gsub(/\*\*(.+?)\*\*/, '\1').strip
      end
  end
end
