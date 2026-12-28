class CreateConversations < ActiveRecord::Migration[8.1]
  def change
    # The assistant knows a channel by its key, so the name can change.
    create_table :channels do |t|
      t.string :key, null: false, index: { unique: true }
      t.string :name, null: false
      t.integer :position, null: false
      t.datetime :read_at
      t.boolean :working, null: false, default: false
      t.datetime :stop_requested_at
      t.timestamps
    end

    create_table :messages do |t|
      t.references :channel, null: false, index: false, foreign_key: true
      t.string :author, null: false
      t.text :text, null: false
      t.string :state, null: false
      t.datetime :sent_at, null: false
      # Made by the device, so sending again after a lost answer isn't repeated.
      t.string :device_key, index: { unique: true }
      t.timestamps
      t.index %i[ channel_id sent_at ]
      t.index :state
    end

    # Buttons under a message, whose text is the question.
    create_table :questions do |t|
      t.references :message, null: false, index: { unique: true }, foreign_key: true
      t.string :key, null: false, index: { unique: true }
      t.datetime :answered_at
      t.datetime :delivered_at
      t.datetime :closed_at
    end

    create_table :question_options do |t|
      t.references :question, null: false, index: false, foreign_key: true
      t.integer :position, null: false
      t.string :label, null: false
      t.string :value, null: false
      t.string :style
      t.boolean :chosen, null: false, default: false
      t.index %i[ question_id position ], unique: true
    end

    create_table :assistant_accesses do |t|
      t.string :token_digest, null: false, index: { unique: true }
      t.datetime :seen_at
      t.timestamps
    end
  end
end
