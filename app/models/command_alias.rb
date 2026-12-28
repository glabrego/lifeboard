class CommandAlias < ApplicationRecord
  belongs_to :command

  validates :name, **Command::NAME
end
