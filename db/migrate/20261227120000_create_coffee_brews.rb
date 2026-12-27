class CreateCoffeeBrews < ActiveRecord::Migration[8.1]
  def change
    # Each note Lifeboard reads, and what couldn't be understood in it.
    create_table :notes do |t|
      t.string :path, null: false, index: { unique: true }
      t.string :digest, null: false
      t.json :problems, null: false, default: []
      t.timestamps
    end

    create_table :coffees do |t|
      t.references :note, null: false, foreign_key: true, index: { unique: true }
      t.string :name, null: false
      t.string :roaster
      t.string :package
      t.json :details, null: false, default: {}
      t.timestamps
    end

    create_table :brews do |t|
      t.references :coffee, null: false, foreign_key: true
      t.integer :position, null: false
      t.date :brewed_on, null: false, index: true
      t.string :brew_method, null: false
      t.string :grinder
      t.string :setup
      t.string :grind
      t.integer :clicks
      t.decimal :dose_g, precision: 5, scale: 1
      t.string :duration
      t.integer :duration_s
      t.decimal :yield_g, precision: 6, scale: 1
      t.string :ratio
      t.integer :water_ml
      t.integer :temperature_c
      t.string :result
      t.timestamps
      t.index %i[ coffee_id position ], unique: true
    end

    # When each source was last read successfully.
    create_table :sources do |t|
      t.string :name, null: false, index: { unique: true }
      t.datetime :read_at
      t.datetime :failed_at
      t.string :error
      t.timestamps
    end
  end
end
