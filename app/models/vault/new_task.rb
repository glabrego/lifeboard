module Vault
  # A task that isn't in the vault yet, and where it goes in the text of a note:
  # below the last one of its section. Everything else stays the same.
  class NewTask
    HEADING = /\A## Tarefas\s*\z/
    NEXT_HEADING = /\A\#{1,2} /
    # What he writes in a section without tasks.
    NOTHING = "Nenhuma tarefa aberta."
    LONGEST = 300
    SIGNS = { "high" => "⏫", "medium" => "🔼", "low" => "🔽" }.freeze

    def initialize(text:, priority: nil, due_on: nil)
      raise Refused, :invalid_task unless text.is_a?(String) && text.present? && text.length <= LONGEST && [ nil, *SIGNS.keys ].include?(priority)

      @task = { text: text.squish, description: nil, status: "open", priority:, recurrence: nil, due_on:, done_on: nil }
    end

    def add_to(note)
      before = TaskList.new(note)
      # The two couldn't be told apart, and it is also what trying again does.
      raise Refused, :already_there if before.tasks.any? { |task| task.except(:description) == @task.except(:description) }

      lines = note.lines
      heading, *section = section_of(lines)
      raise Refused, :no_task_section unless heading

      written = section.reject { |number| lines[number].blank? }
      nothing = written.one? && lines[written.first].strip == NOTHING
      place = nothing ? written.first : (written.last || heading) + 1
      after = insert(lines, place, blank_before: written.empty?, instead: nothing)
      check(before, TaskList.new(after), place)
      after
    end

    private
      # The numbers of its lines, starting with the heading. Code can look like one.
      def section_of(lines)
        code = false
        lines.each_with_index.with_object([]) do |(line, number), section|
          fence = line.match?(/\A\s*```/)
          if !code && !fence
            return section if section.any? && line.match?(NEXT_HEADING)
            next section << number if section.empty? && line.match?(HEADING)
          end
          code = !code if fence
          section << number if section.any?
        end
      end

      def insert(lines, place, blank_before:, instead:)
        ending = lines.first[/\r?\n\z/]
        above = lines[0...place]
        # The last line of the note may not have an end, and then the new one doesn't either.
        open_end = !above.last.end_with?("\n")
        above[-1] += ending if open_end
        [ *above, *(ending if blank_before), line, *(ending unless open_end), *lines[(instead ? place + 1 : place)..] ].join
      end

      def line = [ "- [ ] #{@task[:text]}", SIGNS[@task[:priority]], (@task[:due_on] && "📅 #{@task[:due_on].iso8601}") ].compact.join(" ")

      # Reads it as any other note, to be sure that the text doesn't mean something else.
      def check(before, after, place)
        index = before.lines.count { |number| number < place }
        tasks = after.tasks.dup
        known = tasks.delete_at(index) == @task && tasks == before.tasks
        raise Refused, :unsupported_task unless known && !@task[:text].match?(Regexp.union(TaskWriter::OTHERS, TaskWriter::OTHERS_IN_ROUTINES))
      end
  end
end
