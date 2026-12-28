class CreateForecast < ActiveRecord::Migration[8.1]
  def change
    # Where he is or has been, so each place is looked up only once.
    create_table :cities do |t|
      t.string :name, null: false
      t.string :country, null: false
      t.float :latitude, null: false
      t.float :longitude, null: false
      t.timestamps
      t.index %i[ name country ], unique: true
    end

    # Replaced as a whole at every reading. Past hours aren't kept.
    create_table :forecast_hours do |t|
      t.references :city, null: false, index: false, foreign_key: true
      t.datetime :starts_at, null: false
      t.float :temperature_c, null: false
      t.integer :rain_chance, null: false
      t.float :rain_mm, null: false
      t.integer :weather_code, null: false
      t.index %i[ city_id starts_at ], unique: true
    end
  end
end
