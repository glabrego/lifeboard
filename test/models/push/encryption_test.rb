require "test_helper"
require_relative "../../support/fake_push"

class Push::EncryptionTest < ActiveSupport::TestCase
  # The example of RFC 8291, section 5.
  TEXT = "When I grow up, I want to be a watermelon"
  SALT = "DGv6ra1nlYgDCS1FRnbzlw"
  AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
  SENDER = %w[ yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8 ].freeze
  RECEIVER = %w[ q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94 BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4 ].freeze
  ENCRYPTED = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"

  test "encrypts the official example" do
    encrypted = Push::Encryption.encrypt(TEXT, p256dh: RECEIVER.last, auth: AUTH, sender: pair(*SENDER), salt: decode(SALT))
    assert_equal ENCRYPTED, Base64.urlsafe_encode64(encrypted, padding: false)
  end

  test "only the device can read it, and it is never the same twice" do
    one, other = Array.new(2) { Push::Encryption.encrypt("Olá, café ☕", p256dh: RECEIVER.last, auth: AUTH) }
    assert_not_equal one, other
    assert_equal "Olá, café ☕", FakePush.read(one, key: pair(*RECEIVER), auth: decode(AUTH)).force_encoding("UTF-8")
    assert_raises(OpenSSL::Cipher::CipherError) { FakePush.read(one, key: pair(*SENDER), auth: decode(AUTH)) }
  end

  test "refuses keys that no browser would give" do
    [ [ "", AUTH ], [ RECEIVER.last, "" ], [ RECEIVER.last.sub("BC", "BD"), AUTH ], [ "not base64!", AUTH ], [ RECEIVER.last, "c2hvcnQ" ] ].each do |p256dh, auth|
      assert_raises(Push::Encryption::InvalidKeys) { Push::Encryption.encrypt(TEXT, p256dh:, auth:) }
    end
  end

  private
    def decode(text) = Base64.urlsafe_decode64(text)

    def pair(private_part, public_part)
      asn1 = OpenSSL::ASN1
      OpenSSL::PKey.read(asn1::Sequence([
        asn1::Integer(1), asn1::OctetString(decode(private_part)),
        asn1::ObjectId("prime256v1", 0, :EXPLICIT), asn1::BitString(decode(public_part), 1, :EXPLICIT)
      ]).to_der)
    end
end
