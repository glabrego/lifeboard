require "test_helper"
require_relative "../../support/fake_push"

class Push::SealTest < ActiveSupport::TestCase
  # The same example is in the tests of the app, which opens it with CryptoKit.
  KEY = Base64.strict_encode64((0..31).to_a.pack("C*"))
  NONCE = (100..111).to_a.pack("C*")
  TEXT = '{"message":345,"channel":12,"name":"Notas","temporary":false,"kind":"reminder","text":"Regar a horta",' \
    '"question":{"id":9,"options":[{"id":21,"label":"Já reguei","style":"primary"}]}}'
  SEALED = "ZGVmZ2hpamtsbW5vMzmzAwqaN/lbQGXb7lBG3yGqZ2TlCZ9QneCeZNnNxCXxy3riAn3vZY7RVB2JJ6e/dCn5lVloe06bnd+zw6PO42bo+TT0OV" \
    "5o4gGJJmOoHcQQHWdAhf+vlLqWV7Zbcm454QPmH0lhmg/Gn62xy2LWyhhQonalW4MNnlv8wa7dZ6lBvaLzEhArT+tzZDSlojDj9KKRZGppzFGQ" \
    "sQwoh2TAk7IdBS/kpY2FSWKDh54dzq/kiO/Uas4vBjXKvJBsaHY7YcDvEhHCXw=="

  test "seals the example that the app opens" do
    assert_equal SEALED, Push::Seal.seal(TEXT, KEY, nonce: NONCE)
    assert_equal TEXT, FakePush.open(SEALED, Base64.strict_decode64(KEY))
  end

  test "is never the same twice, and only opens with its secret" do
    one, other = Array.new(2) { Push::Seal.seal("Olá, café ☕", KEY) }
    assert_not_equal one, other
    assert_equal "Olá, café ☕", FakePush.open(one, Base64.strict_decode64(KEY))
    assert_raises(OpenSSL::Cipher::CipherError) { FakePush.open(one, "a" * 32) }
  end
end
