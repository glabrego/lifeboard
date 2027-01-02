class CreateAppNotifications < ActiveRecord::Migration[8.1]
  def change
    # The key that Apple gave to send notifications to the app. There is only one.
    create_table :apple_keys do |t|
      t.text :pem, null: false
      t.text :key_id, null: false
      t.text :team_id, null: false
      t.timestamps
    end

    # A device with the app. The digest is what finds it again, because the token is encrypted.
    create_table :app_devices do |t|
      t.string :token_digest, null: false, index: { unique: true }
      t.text :token, null: false
      # Made by the device, to read what Apple can't.
      t.text :secret, null: false
      t.string :environment, null: false
      # Whether a reminder can break through Focus there.
      t.boolean :breaks_focus, null: false, default: false
      t.timestamps
    end

    change_table :channels, bulk: true do |t|
      # How what arrives by itself is told: sound, silent or none.
      t.string :alert, null: false, default: "sound"
      # The last message that answered what he had said. What he said after it still waits.
      t.integer :answered_message_id, null: false, default: 0
    end

    # What the assistant says about a message.
    change_table :messages, bulk: true do |t|
      t.boolean :reminder, null: false, default: false
      t.boolean :permission, null: false, default: false
      # It waits for him, without buttons.
      t.boolean :asking, null: false, default: false
    end

    up_only do
      execute "UPDATE channels SET alert = 'none' WHERE notifies = FALSE"
      execute "UPDATE channels SET answered_message_id = (SELECT COALESCE(MAX(id), 0) FROM messages WHERE channel_id = channels.id AND author = 'assistant')"
    end
  end
end
