class CreateDays < ActiveRecord::Migration[8.1]
  def change
    create_table :days do |t|
      t.references :note, null: false, index: { unique: true }, foreign_key: true
      t.date :date, null: false, index: { unique: true }
      t.string :weather
      t.timestamps
    end

    create_table :log_entries do |t|
      t.references :day, null: false, foreign_key: true
      t.integer :position, null: false
      t.string :time
      t.text :text, null: false
      t.timestamps
    end

    create_table :log_entry_tags do |t|
      t.references :log_entry, null: false, index: false, foreign_key: true
      t.string :name, null: false, index: true
      t.index %i[ log_entry_id name ], unique: true
    end

    create_table :log_cards do |t|
      t.references :log_entry, null: false, index: false, foreign_key: true
      t.integer :position, null: false
      t.string :kind, null: false
      t.string :title, null: false
      t.string :subtitle
      t.string :url
      t.text :note
      t.boolean :collapsed, null: false, default: false
      t.index %i[ log_entry_id position ], unique: true
    end

    create_table :images do |t|
      t.string :path, null: false, index: { unique: true }
      t.string :stamp, null: false
      t.string :digest, null: false, index: true
      t.integer :width, null: false
      t.integer :height, null: false
      t.timestamps
    end

    create_table :log_card_images do |t|
      t.references :log_card, null: false, foreign_key: true
      t.references :image, null: false, foreign_key: true
      t.integer :position, null: false
      t.string :theme
    end
  end
end
