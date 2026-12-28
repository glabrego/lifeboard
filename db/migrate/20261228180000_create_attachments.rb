class CreateAttachments < ActiveRecord::Migration[8.1]
  def change
    # A photo or file of a message. It has none until the message is sent.
    create_table :attachments do |t|
      t.references :message, foreign_key: true
      # Made by who sends it, so sending again after a lost answer isn't repeated.
      # The original on the disk has this name.
      t.string :device_key, null: false, index: { unique: true }
      t.integer :position
      t.string :kind, null: false
      t.string :name, null: false
      t.string :content_type, null: false
      t.integer :bytes, null: false
      # The smaller copy, which only photos have.
      t.string :digest, index: { unique: true }
      t.integer :width
      t.integer :height
      t.datetime :original_deleted_at
      t.timestamps
    end
  end
end
