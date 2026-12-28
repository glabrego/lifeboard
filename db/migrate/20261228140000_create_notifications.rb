class CreateNotifications < ActiveRecord::Migration[8.1]
  def change
    # What identifies this server to the push services. There is only one.
    create_table :push_keys do |t|
      t.text :pem, null: false
      t.timestamps
    end

    # A device that gets notifications. The digest is what finds it again,
    # because the address is encrypted.
    create_table :push_subscriptions do |t|
      t.string :endpoint_digest, null: false, index: { unique: true }
      t.text :endpoint, null: false
      t.text :p256dh, null: false
      t.text :auth, null: false
      t.timestamps
    end

    change_table :channels, bulk: true do |t|
      t.boolean :notifies, null: false, default: true
      # The last message of the assistant that he saw to the end or was told about.
      t.integer :settled_message_id, null: false, default: 0
    end

    # What is already there isn't news.
    up_only { execute "UPDATE channels SET settled_message_id = (SELECT COALESCE(MAX(id), 0) FROM messages WHERE channel_id = channels.id)" }
  end
end
