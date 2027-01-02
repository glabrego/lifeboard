module Push
  # Says to a push service who sends a notification: a JWT, signed with ES256.
  module Signed
    module_function

    def token(pair, claims, **header)
      signed = [ { typ: "JWT", alg: "ES256", **header }, claims ].map { |part| encode(part.to_json) }.join(".")
      "#{signed}.#{encode(signature(pair, signed))}"
    end

    def encode(bytes) = Base64.urlsafe_encode64(bytes, padding: false)

    # OpenSSL answers in ASN.1, and here the two numbers go one after the other.
    def signature(pair, text)
      OpenSSL::ASN1.decode(pair.sign("SHA256", text)).value.map { |number| number.value.to_s(2).rjust(32, "\0") }.join
    end
  end
end
