class CreateCommands < ActiveRecord::Migration[8.1]
  def change
    create_table :commands do |t|
      t.string :name, null: false, index: { unique: true }
      t.string :kind, null: false
      t.string :description, null: false, default: ""
      # What can come after the name, such as "[model]".
      t.string :hint, null: false, default: ""
      t.timestamps
    end

    # Other names of the same command.
    create_table :command_aliases do |t|
      t.references :command, null: false, index: false, foreign_key: true
      t.string :name, null: false
      t.index %i[ command_id name ], unique: true
    end
  end
end
