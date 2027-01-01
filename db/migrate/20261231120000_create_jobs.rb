class CreateJobs < ActiveRecord::Migration[8.1]
  def change
    # Something long that the assistant does, shown in the conversation where he asked for it.
    create_table :jobs do |t|
      t.references :channel, null: false, foreign_key: true
      # Chosen by the assistant, which sends the whole job again with it.
      t.string :key, null: false, index: { unique: true }
      t.string :title, null: false
      t.datetime :started_at, null: false
      t.datetime :ended_at
      t.text :note
      t.boolean :problem, null: false, default: false
      t.timestamps
    end

    create_table :job_helpers do |t|
      t.references :job, null: false, foreign_key: true, index: false
      t.integer :position, null: false
      t.string :name, null: false
      t.string :state, null: false
      # What it is doing, or why it stopped.
      t.string :now
      t.datetime :now_at
      # Starts only when the ones without this end.
      t.boolean :after, null: false, default: false
      t.datetime :started_at
      t.index %i[ job_id name ], unique: true
    end

    create_table :job_steps do |t|
      t.references :job_helper, null: false, foreign_key: true, index: false
      t.integer :position, null: false
      t.string :name, null: false
      # How long it should take. When the job ends isn't stored: see docs/decisions/0039.
      t.integer :minutes
      t.datetime :done_at
      t.index %i[ job_helper_id position ], unique: true
    end

    create_table :job_shots do |t|
      t.references :job_helper, null: false, foreign_key: true
      t.integer :position, null: false
      t.string :key, null: false, index: { unique: true }
      # Of the small picture, which arrives after the job. Until then there is none.
      t.string :digest, index: { unique: true }
    end
  end
end
