class CreateTasks < ActiveRecord::Migration[8.1]
  def change
    create_table :projects do |t|
      t.references :note, null: false, index: { unique: true }, foreign_key: true
      t.references :area, foreign_key: { to_table: :projects }
      t.string :name, null: false
      t.string :kind, null: false
      t.boolean :archived, null: false, default: false
      t.timestamps
    end

    create_table :tasks do |t|
      t.references :project, null: false, foreign_key: true
      t.integer :position, null: false
      t.text :text, null: false
      t.text :description
      t.string :status, null: false, index: true
      t.string :priority
      t.string :recurrence
      t.date :due_on, index: true
      t.date :done_on, index: true
      t.timestamps
    end

    add_column :days, :day_off, :boolean, null: false, default: false
  end
end
