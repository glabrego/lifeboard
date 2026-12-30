module Vault
  # Completes, reopens or postpones one task in the text of a note, as the Tasks
  # plugin for Obsidian does. Everything else stays the same, byte by byte. What it doesn't
  # know how to keep is refused.
  class TaskWriter
    KNOWN = %i[ text status priority recurrence due_on done_on ].freeze
    # A link to the line and spaces stay at the end.
    LINE = /\A(?<bullet>[-*+]) \[(?<mark>.)\](?<content> .*?)(?<link> +\^[a-zA-Z0-9-]+)?(?<space>\s*)\z/
    DUE = /(📅\uFE0F? *)\d{4}-\d\d-\d\d/
    DONE = / ?✅\uFE0F? *\d{4}-\d\d-\d\d/
    # Signs of the plugin that change what completing a task does.
    OTHERS = /[✅❌🏁]/
    OTHERS_IN_ROUTINES = /[🔁📅📆🗓⏳⌛🛫➕🆔⛔]/

    # The task is what Lifeboard knows about it, with at least the keys above.
    def initialize(note, task)
      @lines = note.lines
      @list = TaskList.new(note)
      @task = KNOWN.index_with { |key| task[key] }
      found = @list.tasks.each_index.select { |index| @list.tasks[index].slice(*KNOWN) == @task }
      # Two equal tasks can't be told apart.
      raise Refused, :changed_in_vault unless found.one?

      @index = found.first
      @number = @list.lines[@index]
      @line = @lines[@number].match(LINE)
    end

    def complete(on:)
      refuse_unless(@line && @line[:mark] == " " && !@line[:content].match?(OTHERS))
      following = "#{next_line(@line[:content], done_on: on)}#{line_ending}" if routine?

      result([ following, written("x", "#{@line[:content]} ✅ #{on.iso8601}") ].compact.join, from: @number, status: "done", done_on: on)
    end

    # The next occurrence of a routine is removed too, but only when it is still
    # what was written.
    def reopen
      refuse_unless(@line && @line[:mark].casecmp?("x") && @line[:content].scan(DONE).one?)
      content = @line[:content].sub(DONE, "")
      refuse_unless(!content.match?(OTHERS))
      if routine?
        following = next_line(content, done_on: @task[:done_on])
        raise Refused, :next_changed unless @number.positive? && @lines[@number - 1].chomp == following
      end

      result(written(" ", content), from: following ? @number - 1 : @number, status: "open", done_on: nil)
    end

    # Not a routine, because the next times are counted from its date.
    def postpone(to:)
      refuse_unless(@line && @line[:mark] == " " && !@line[:content].match?(OTHERS) && !routine?)
      content = @line[:content]
      content = content.match?(DUE) ? content.sub(DUE) { "#{$1}#{to.iso8601}" } : "#{content} 📅 #{to.iso8601}"

      result(written(" ", content), from: @number, due_on: to)
    end

    private
      def refuse_unless(known)
        raise Refused, :unsupported_task unless known
      end

      # The sign alone is enough, because a rule that wasn't understood would
      # otherwise be lost.
      def routine? = @line[:content].include?("🔁")

      def written(mark, content) = "#{@line[:bullet]} [#{mark}]#{content}#{@line[:link]}#{@line[:space]}"

      # Two lines can't have the same link.
      def next_line(content, done_on:)
        due_on = @task[:due_on] && Recurrence.new(@task[:recurrence]).next_date(due_on: @task[:due_on], done_on:)
        raise Refused, :unsupported_recurrence unless due_on && only_known_signs?(content)

        "#{@line[:bullet]} [ ]#{content.sub(DUE) { "#{$1}#{due_on.iso8601}" }}#{@line[:space].delete("\r\n")}"
      end

      # The plugin reads the signs from the end of the line. With any other text
      # among them, it doesn't see the ones before it.
      def only_known_signs?(content)
        text, signs = content.partition(/[🔁📅].*/).first(2)
        rest = signs.sub(TaskList::RECURRENCE, "").sub(DUE, "").gsub(TaskList::PRIORITY, "").gsub(/(?<=\s)#\S+/, "")
        rest.blank? && !text.match?(OTHERS_IN_ROUTINES)
      end

      # The last line may not have one.
      def line_ending = @line[:space][/\r?\n\z/] || @lines.first[/\r?\n\z/]

      # Reads the result as any other note, to be sure that only the task changed.
      def result(text, from:, **change)
        note = [ *@lines[0...from], text, *@lines[(@number + 1)..] ].join
        before, after = [ @list, TaskList.new(note) ].map { |list| list.tasks.dup }
        before[@index] = before[@index].merge(change)
        # The next occurrence is right above.
        change[:status] == "done" ? after.delete_at(@index) : before.delete_at(@index - 1) if routine?
        refuse_unless(before == after)
        note
      end
  end
end
