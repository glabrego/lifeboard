class CreateCalendars < ActiveRecord::Migration[8.1]
  def change
    # Lifeboard's own access to Google. There is at most one.
    create_table :google_accounts do |t|
      t.text :client_id
      t.text :client_secret
      t.text :refresh_token
      # Only while waiting for the answer to a request for authorization.
      t.string :state_digest
      t.text :code_verifier
      t.datetime :state_expires_at
      t.timestamps
    end

    create_table :calendars do |t|
      t.string :external_id, null: false, index: { unique: true }
      t.string :name, null: false
      t.string :kind, null: false
      t.boolean :followed, null: false, default: false
      t.string :sync_token
      t.datetime :read_in_full_at
      t.timestamps
    end

    # What comes from Google.
    create_table :events do |t|
      t.references :calendar, null: false, index: false, foreign_key: true
      t.string :external_id, null: false
      t.string :series_id, null: false
      t.string :title
      t.datetime :starts_at, null: false
      t.datetime :ends_at, null: false
      t.boolean :all_day, null: false, default: false
      t.string :location
      t.timestamps
      t.index %i[ calendar_id external_id ], unique: true
    end

    # What he writes. It refers to what Google calls the event, not to the
    # record, so it is still there if the event disappears and returns.
    create_table :event_edits do |t|
      t.references :calendar, null: false, index: false, foreign_key: true
      t.string :series_id, null: false
      t.string :external_id, null: false, default: ""
      t.string :title
      t.string :location
      t.text :note
      t.timestamps
      t.index %i[ calendar_id series_id external_id ], unique: true
    end
  end
end
