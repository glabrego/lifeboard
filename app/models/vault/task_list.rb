module Vault
  # Reads the note of an area or project, with its tasks. Tasks follow the
  # format of the Tasks plugin for Obsidian: a checkbox, the text, and then
  # signs for the priority, the recurrence and the dates.
  class TaskList
    # Raise it when the result for the same note changes.
    VERSION = 1
    PATTERN = "References/*.md"
    FRONTMATTER = /\A---\r?\n(.*?)^---\r?$/m
    KIND = /^type: *["']?(#{Project::KINDS.join("|")})["']? *$/
    AREA = /^area: *["']?\[\[([^\]|]+)/
    ARCHIVED = /^archived: *true *$/

    TASK = /\A[-*+] \[(.)\] +(.*)\z/
    STATUSES = { "x" => "done", "X" => "done", "-" => "cancelled" }.freeze
    # Emoji may be followed by an invisible character that asks for its drawing.
    DATE = /(\p{So})\uFE0F? *(\d{4}-\d\d-\d\d)/
    SIGNED_DATES = "📅✅❌➕⏳🛫".freeze
    PRIORITIES = { "🔺" => "high", "⏫" => "high", "🔼" => "medium", "🔽" => "low", "⏬" => "low" }.freeze
    PRIORITY = /(#{PRIORITIES.keys.join("|")})\uFE0F?/
    RECURRENCE = /🔁\uFE0F? *(every [\w, ]*\w)/

    # The lines are where each task is in the note, counting from zero.
    attr_reader :tasks, :lines

    def initialize(text)
      @frontmatter = text[FRONTMATTER, 1].to_s.delete("\r")
      @tasks = []
      @lines = []
      read(text) if found?
    end

    def found? = !kind.nil?

    def kind = @frontmatter[KIND, 1]

    def area_name = (File.basename(@frontmatter[AREA, 1].strip) if @frontmatter.match?(AREA))

    def archived? = @frontmatter.match?(ARCHIVED)

    private
      def read(text)
        code = false
        task = nil
        text.each_line(chomp: true).with_index do |line, number|
          fence = line.match?(/\A\s*```/)
          if !code && !fence && (match = line.match(TASK))
            @tasks << (task = parse(*match.captures))
            @lines << number
          elsif task && line.match?(/\A(\t| {2,})\S/)
            # Indented lines right below a task describe it.
            task[:description] = [ task[:description], line.sub(/\A(\t| {2})/, "") ].compact.join("\n")
          else
            task = nil
          end
          code = !code if fence
        end
      end

      def parse(mark, line)
        dates = {}
        text = line.gsub(DATE) { |sign| SIGNED_DATES.include?($1) ? (dates[$1] = date($2); "") : sign }
        {
          text: text.gsub(RECURRENCE, "").gsub(PRIORITY, "").squeeze(" ").strip, description: nil,
          status: STATUSES.fetch(mark, "open"), priority: PRIORITIES[text[PRIORITY, 1]], recurrence: text[RECURRENCE, 1],
          due_on: dates["📅"], done_on: dates["✅"]
        }
      end

      def date(text)
        Date.iso8601(text)
      rescue Date::Error
        nil
      end
  end
end
