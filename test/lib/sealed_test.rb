require "test_helper"

class SealedTest < ActiveSupport::TestCase
  KEY = "ab" * 32

  test "opens only with the same key and shows nothing of the content" do
    sealed = Lifeboard::Sealed.seal("a made-up secret", KEY)

    assert_equal "a made-up secret", Lifeboard::Sealed.open(sealed, KEY)
    assert_not_includes sealed, "made-up"
    assert_not_equal sealed, Lifeboard::Sealed.seal("a made-up secret", KEY)
    assert_raises(Lifeboard::Sealed::Invalid) { Lifeboard::Sealed.open(sealed, "cd" * 32) }
  end

  test "refuses content that was changed or cut" do
    sealed = Lifeboard::Sealed.seal("a made-up secret", KEY)
    changed = sealed.dup.tap { |bytes| bytes.setbyte(-1, bytes.getbyte(-1) ^ 1) }

    [ changed, sealed[0..-2], sealed[0, 30], "" ].each do |bytes|
      assert_raises(Lifeboard::Sealed::Invalid) { Lifeboard::Sealed.open(bytes, KEY) }
    end
  end
end
