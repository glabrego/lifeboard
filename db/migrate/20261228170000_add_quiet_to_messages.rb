class AddQuietToMessages < ActiveRecord::Migration[8.1]
  def change
    # Shown in the conversation, but not worth a notification.
    add_column :messages, :quiet, :boolean, null: false, default: false
  end
end
