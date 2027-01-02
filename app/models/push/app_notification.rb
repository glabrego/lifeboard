module Push
  # What a device with the app gets. Apple and the locked phone only read what kind it is, and the
  # rest is sealed for the app. See docs/decisions/0041-notifications-of-the-app.md
  class AppNotification
    WAITING, NEW = "Esperando sua resposta", "Mensagem nova"
    WORDS = { "permission" => WAITING, "asking" => WAITING, "reminder" => "Lembrete", "answer" => NEW, "news" => NEW }.freeze
    # Apple refuses a larger one.
    LARGEST = 4096
    # More buttons than these don't fit in a notification.
    MOST_OPTIONS = 3

    def initialize(message, kind, secret:, breaks_focus:)
      @message, @kind, @secret, @breaks_focus = message, kind, secret, breaks_focus
    end

    # The text is cut to fit. Choices so long that there is no place for it are left out, or
    # nothing would arrive.
    def body
      [ question, nil ].each do |question|
        text = @message.preview
        text = text.chop until text.empty? || (body = with(text, question)).bytesize < LARGEST
        return body if text.present?
      end
      with("", nil)
    end

    private
      def with(text, question)
        content = { message: @message.id, channel: channel.id, name: channel.name, temporary: channel.temporary?, kind: @kind, text:, question: }
        JSON.generate(aps:, sealed: Seal.seal(JSON.generate(content), @secret))
      end

      def aps
        {
          alert: { title: "Lifeboard", body: WORDS.fetch(@kind) }, "mutable-content": 1, **({ sound: "default" } unless silent?),
          "interruption-level": level, "thread-id": "channel-#{channel.id}"
        }
      end

      def level
        return "passive" if silent?

        @kind == "reminder" && @breaks_focus ? "time-sensitive" : "active"
      end

      def silent? = @kind == "news" && channel.alert != "sound"

      # To allow a command he has to see it, so that one only opens the conversation.
      def question
        open = @message.questions.select(&:open?)
        return if @kind == "permission" || !open.one? || open.first.options.size > MOST_OPTIONS

        { id: open.first.id, options: open.first.options.map { |option| { id: option.id, label: option.label, style: option.style } } }
      end

      def channel = @message.channel
  end
end
