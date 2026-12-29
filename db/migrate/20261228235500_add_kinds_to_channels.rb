class AddKindsToChannels < ActiveRecord::Migration[8.1]
  def change
    change_table :channels, bulk: true do |t|
      # A temporary conversation is deleted some days after its last message.
      t.string :kind, null: false, default: "channel"
      # What the assistant follows in this channel.
      t.text :instructions
      # A deleted channel stays without its messages, so that what still comes to its key
      # goes to the main one, and until the assistant has forgotten it too.
      t.datetime :deleted_at
      t.datetime :forgotten_at
    end
    # What he captured to become a task or an event.
    add_column :messages, :intent, :string
  end
end
