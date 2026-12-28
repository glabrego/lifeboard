# The beginning of a text in one line, without the signs of Markdown. It
# understands the same ones as web/src/lib/markdown.ts.
module Preview
  LONGEST = 150
  # Enough for the longest preview, without going through the whole text.
  START = 2000

  SIGNS = [
    [ /^\s*```.*$/, "" ],
    [ /^\s*(?:[-*]|>|\#{1,6})[ \t]+/, "" ],
    [ /!?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/, '\1' ],
    [ /!?\[([^\]]+)\]\([^\s)]*\)/, '\1' ],
    [ /(\*\*|==|~~)(.+?)\1/, '\2' ],
    [ /(?<![[:alnum:]*\\])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![[:alnum:]*])/, '\1' ],
    [ /`([^`]+)`/, '\1' ],
    [ /\\([!-\/:-@\[-`{-~])/, '\1' ]
  ].freeze

  def self.of(text)
    SIGNS.reduce(text.first(START)) { |left, (sign, words)| left.gsub(sign, words) }.squish.truncate(LONGEST, separator: " ", omission: "…")
  end
end
