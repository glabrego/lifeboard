class CreateMeasures < ActiveRecord::Migration[8.1]
  def change
    create_table :workouts do |t|
      t.references :log_entry, null: false, index: { unique: true }, foreign_key: true
      t.string :kind, null: false
      t.integer :distance_m
      t.integer :duration_s
    end

    create_table :fill_ups do |t|
      t.references :log_entry, null: false, index: { unique: true }, foreign_key: true
      t.decimal :liters, precision: 6, scale: 2, null: false
      t.decimal :total, precision: 8, scale: 2
      t.decimal :price_per_liter, precision: 6, scale: 2
      t.integer :odometer_km
      t.decimal :km_per_liter, precision: 5, scale: 1
    end

    create_table :readings do |t|
      t.references :log_entry, null: false, index: { unique: true }, foreign_key: true
      t.string :book, null: false
      t.integer :percent, null: false
      t.integer :minutes
    end
  end
end
