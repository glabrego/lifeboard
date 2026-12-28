require "net/http"

module Google
  # The message is a code, never what Google answered, which could have personal
  # data. It ends up in logs and in the settings.
  class Error < StandardError
    def code = message
  end
end
