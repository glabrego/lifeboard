class AddDoingToChannels < ActiveRecord::Migration[8.1]
  def change
    # The kind of thing that the assistant is doing there now, never what it is.
    add_column :channels, :doing, :string
  end
end
