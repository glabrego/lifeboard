module Vault
  # A change that wasn't made, with nothing written. The code says why.
  class Refused < StandardError
    attr_reader :code

    def initialize(code)
      @code = code
      super(code.to_s)
    end
  end
end
