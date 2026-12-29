# A text in one line, without the signs of Markdown, and its beginning. It
# understands the same ones as web/src/lib/markdown.ts.
module Preview
  LONGEST = 150
  # Enough for the longest preview, without looking for signs in the whole text.
  START = 2000

  # What is between two "||" is covered until he taps it. Code and what is
  # escaped are skipped, and two "||" with nothing between them are text.
  CODE = /`[^`\n]+`/
  COVERED = /
    ^[ \t]*```.*(?:\n(?![ \t]*```).*)*(?:\n.*)? | \\. | #{CODE} | \|\|[ \t]*\|{2,} |
    \|\|(?<words>(?:\\. | #{CODE} | `(?![^`\n]+`) | [^`\\\n])+?)\|\|
  /x
  COVER = "▒▒▒"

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

  # It is covered before the text is cut, or the end of a covered part could be left out.
  def self.of(text, cover: COVER, longest: LONGEST) = words(cover(text, cover).first(START)).truncate(longest, separator: " ", omission: "…")

  def self.words(text) = SIGNS.reduce(text) { |left, (sign, words)| left.gsub(sign, words) }.squish

  # Puts something in the place of what is covered.
  def self.cover(text, cover) = text.gsub(COVERED) { |whole| $~[:words] ? cover : whole }
end
