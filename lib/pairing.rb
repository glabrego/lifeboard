# Pairs what was read from a note with the records it had before, so a record
# keeps its identity when only part of it changes.
module Pairing
  # Tries each group of keys in turn, from the strictest. Returns the record of
  # each content, by identity, and the records that are left.
  def self.match(records, contents, *groups)
    remaining = records.to_a
    matches = {}.compare_by_identity
    groups.each do |keys|
      contents.each do |content|
        next if matches[content] || content.values_at(*keys).all?(&:blank?)

        index = remaining.index { |record| keys.all? { |key| record[key] == content[key] } }
        matches[content] = remaining.delete_at(index) if index
      end
    end
    [ matches, remaining ]
  end
end
