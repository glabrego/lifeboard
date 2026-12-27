class CreateChanges < ActiveRecord::Migration[8.1]
  def change
    # The latest change to each record, in order. Devices ask for what comes
    # after the last one they have.
    create_table :changes do |t|
      t.string :record_type, null: false
      t.integer :record_id, null: false
      t.boolean :deleted, null: false, default: false
      t.index %i[ record_type record_id ], unique: true
    end

    create_table :settings do |t|
      t.string :name, null: false, index: { unique: true }
      t.string :value, null: false
    end

    up_only do
      execute "INSERT INTO changes (record_type, record_id) SELECT 'Coffee', id FROM coffees"
      execute "INSERT INTO changes (record_type, record_id) SELECT 'Brew', id FROM brews"
    end
  end
end
