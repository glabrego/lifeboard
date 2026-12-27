# "cafe" for "#log/cafe". Other words with "#" are only part of the text.
class LogEntryTag < ApplicationRecord
  belongs_to :log_entry
end
