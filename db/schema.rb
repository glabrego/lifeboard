# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2027_01_02_170000) do
  create_table "app_devices", force: :cascade do |t|
    t.string "token_digest", null: false
    t.text "token", null: false
    t.text "secret", null: false
    t.string "environment", null: false
    t.boolean "breaks_focus", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["token_digest"], name: "index_app_devices_on_token_digest", unique: true
  end

  create_table "apple_keys", force: :cascade do |t|
    t.text "pem", null: false
    t.text "key_id", null: false
    t.text "team_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "assistant_accesses", force: :cascade do |t|
    t.string "token_digest", null: false
    t.datetime "seen_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["token_digest"], name: "index_assistant_accesses_on_token_digest", unique: true
  end

  create_table "attachments", force: :cascade do |t|
    t.integer "message_id"
    t.string "device_key", null: false
    t.integer "position"
    t.string "kind", null: false
    t.string "name", null: false
    t.string "content_type", null: false
    t.integer "bytes", null: false
    t.string "digest"
    t.integer "width"
    t.integer "height"
    t.datetime "original_deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "seconds"
    t.text "transcript"
    t.string "wave"
    t.index ["device_key"], name: "index_attachments_on_device_key", unique: true
    t.index ["digest"], name: "index_attachments_on_digest", unique: true
    t.index ["message_id"], name: "index_attachments_on_message_id"
  end

  create_table "brews", force: :cascade do |t|
    t.integer "coffee_id", null: false
    t.integer "position", null: false
    t.date "brewed_on", null: false
    t.string "brew_method", null: false
    t.string "grinder"
    t.string "setup"
    t.string "grind"
    t.integer "clicks"
    t.decimal "dose_g", precision: 5, scale: 1
    t.string "duration"
    t.integer "duration_s"
    t.decimal "yield_g", precision: 6, scale: 1
    t.string "ratio"
    t.integer "water_ml"
    t.integer "temperature_c"
    t.string "result"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["brewed_on"], name: "index_brews_on_brewed_on"
    t.index ["coffee_id", "position"], name: "index_brews_on_coffee_id_and_position", unique: true
    t.index ["coffee_id"], name: "index_brews_on_coffee_id"
  end

  create_table "calendars", force: :cascade do |t|
    t.string "external_id", null: false
    t.string "name", null: false
    t.string "kind", null: false
    t.boolean "followed", default: false, null: false
    t.string "sync_token"
    t.datetime "read_in_full_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "counts", default: false, null: false
    t.index ["external_id"], name: "index_calendars_on_external_id", unique: true
  end

  create_table "changes", force: :cascade do |t|
    t.string "record_type", null: false
    t.integer "record_id", null: false
    t.boolean "deleted", default: false, null: false
    t.index ["record_type", "record_id"], name: "index_changes_on_record_type_and_record_id", unique: true
  end

  create_table "channels", force: :cascade do |t|
    t.string "key", null: false
    t.string "name", null: false
    t.integer "position", null: false
    t.datetime "read_at"
    t.boolean "working", default: false, null: false
    t.datetime "stop_requested_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "notifies", default: true, null: false
    t.integer "settled_message_id", default: 0, null: false
    t.string "kind", default: "channel", null: false
    t.text "instructions"
    t.datetime "deleted_at"
    t.datetime "forgotten_at"
    t.string "doing"
    t.string "alert", default: "sound", null: false
    t.integer "answered_message_id", default: 0, null: false
    t.index ["key"], name: "index_channels_on_key", unique: true
  end

  create_table "cities", force: :cascade do |t|
    t.string "name", null: false
    t.string "country", null: false
    t.float "latitude", null: false
    t.float "longitude", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["name", "country"], name: "index_cities_on_name_and_country", unique: true
  end

  create_table "coffees", force: :cascade do |t|
    t.integer "note_id", null: false
    t.string "name", null: false
    t.string "roaster"
    t.string "package"
    t.json "details", default: {}, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["note_id"], name: "index_coffees_on_note_id", unique: true
  end

  create_table "command_aliases", force: :cascade do |t|
    t.integer "command_id", null: false
    t.string "name", null: false
    t.index ["command_id", "name"], name: "index_command_aliases_on_command_id_and_name", unique: true
  end

  create_table "commands", force: :cascade do |t|
    t.string "name", null: false
    t.string "kind", null: false
    t.string "description", default: "", null: false
    t.string "hint", default: "", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["name"], name: "index_commands_on_name", unique: true
  end

  create_table "days", force: :cascade do |t|
    t.integer "note_id", null: false
    t.date "date", null: false
    t.string "weather"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "day_off", default: false, null: false
    t.index ["date"], name: "index_days_on_date", unique: true
    t.index ["note_id"], name: "index_days_on_note_id", unique: true
  end

  create_table "event_edits", force: :cascade do |t|
    t.integer "calendar_id", null: false
    t.string "series_id", null: false
    t.string "external_id", default: "", null: false
    t.string "title"
    t.string "location"
    t.text "note"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["calendar_id", "series_id", "external_id"], name: "index_event_edits_on_calendar_id_and_series_id_and_external_id", unique: true
  end

  create_table "events", force: :cascade do |t|
    t.integer "calendar_id", null: false
    t.string "external_id", null: false
    t.string "series_id", null: false
    t.string "title"
    t.datetime "starts_at", null: false
    t.datetime "ends_at", null: false
    t.boolean "all_day", default: false, null: false
    t.string "location"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["calendar_id", "external_id"], name: "index_events_on_calendar_id_and_external_id", unique: true
  end

  create_table "fill_ups", force: :cascade do |t|
    t.integer "log_entry_id", null: false
    t.decimal "liters", precision: 6, scale: 2, null: false
    t.decimal "total", precision: 8, scale: 2
    t.decimal "price_per_liter", precision: 6, scale: 2
    t.integer "odometer_km"
    t.decimal "km_per_liter", precision: 5, scale: 1
    t.index ["log_entry_id"], name: "index_fill_ups_on_log_entry_id", unique: true
  end

  create_table "forecast_hours", force: :cascade do |t|
    t.integer "city_id", null: false
    t.datetime "starts_at", null: false
    t.float "temperature_c", null: false
    t.integer "rain_chance", null: false
    t.float "rain_mm", null: false
    t.integer "weather_code", null: false
    t.index ["city_id", "starts_at"], name: "index_forecast_hours_on_city_id_and_starts_at", unique: true
  end

  create_table "google_accounts", force: :cascade do |t|
    t.text "client_id"
    t.text "client_secret"
    t.text "refresh_token"
    t.string "state_digest"
    t.text "code_verifier"
    t.datetime "state_expires_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "images", force: :cascade do |t|
    t.string "path", null: false
    t.string "stamp", null: false
    t.string "digest", null: false
    t.integer "width", null: false
    t.integer "height", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["digest"], name: "index_images_on_digest"
    t.index ["path"], name: "index_images_on_path", unique: true
  end

  create_table "job_helpers", force: :cascade do |t|
    t.integer "job_id", null: false
    t.integer "position", null: false
    t.string "name", null: false
    t.string "state", null: false
    t.string "now"
    t.datetime "now_at"
    t.boolean "after", default: false, null: false
    t.datetime "started_at"
    t.index ["job_id", "name"], name: "index_job_helpers_on_job_id_and_name", unique: true
  end

  create_table "job_shots", force: :cascade do |t|
    t.integer "job_helper_id", null: false
    t.integer "position", null: false
    t.string "key", null: false
    t.string "digest"
    t.index ["digest"], name: "index_job_shots_on_digest", unique: true
    t.index ["job_helper_id"], name: "index_job_shots_on_job_helper_id"
    t.index ["key"], name: "index_job_shots_on_key", unique: true
  end

  create_table "job_steps", force: :cascade do |t|
    t.integer "job_helper_id", null: false
    t.integer "position", null: false
    t.string "name", null: false
    t.integer "minutes"
    t.datetime "done_at"
    t.index ["job_helper_id", "position"], name: "index_job_steps_on_job_helper_id_and_position", unique: true
  end

  create_table "jobs", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.string "key", null: false
    t.string "title", null: false
    t.datetime "started_at", null: false
    t.datetime "ended_at"
    t.text "note"
    t.boolean "problem", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_jobs_on_channel_id"
    t.index ["key"], name: "index_jobs_on_key", unique: true
  end

  create_table "log_card_images", force: :cascade do |t|
    t.integer "log_card_id", null: false
    t.integer "image_id", null: false
    t.integer "position", null: false
    t.string "theme"
    t.index ["image_id"], name: "index_log_card_images_on_image_id"
    t.index ["log_card_id"], name: "index_log_card_images_on_log_card_id"
  end

  create_table "log_cards", force: :cascade do |t|
    t.integer "log_entry_id", null: false
    t.integer "position", null: false
    t.string "kind", null: false
    t.string "title", null: false
    t.string "subtitle"
    t.string "url"
    t.text "note"
    t.boolean "collapsed", default: false, null: false
    t.string "about"
    t.string "rating"
    t.index ["log_entry_id", "position"], name: "index_log_cards_on_log_entry_id_and_position", unique: true
  end

  create_table "log_entries", force: :cascade do |t|
    t.integer "day_id", null: false
    t.integer "position", null: false
    t.string "time"
    t.text "text", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["day_id"], name: "index_log_entries_on_day_id"
  end

  create_table "log_entry_tags", force: :cascade do |t|
    t.integer "log_entry_id", null: false
    t.string "name", null: false
    t.index ["log_entry_id", "name"], name: "index_log_entry_tags_on_log_entry_id_and_name", unique: true
    t.index ["name"], name: "index_log_entry_tags_on_name"
  end

  create_table "messages", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.string "author", null: false
    t.text "text", null: false
    t.string "state", null: false
    t.datetime "sent_at", null: false
    t.string "device_key"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "quiet", default: false, null: false
    t.string "speech"
    t.string "intent"
    t.boolean "reminder", default: false, null: false
    t.boolean "permission", default: false, null: false
    t.boolean "asking", default: false, null: false
    t.index ["channel_id", "sent_at"], name: "index_messages_on_channel_id_and_sent_at"
    t.index ["device_key"], name: "index_messages_on_device_key", unique: true
    t.index ["state"], name: "index_messages_on_state"
  end

  create_table "notes", force: :cascade do |t|
    t.string "path", null: false
    t.string "digest", null: false
    t.json "problems", default: [], null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["path"], name: "index_notes_on_path", unique: true
  end

  create_table "projects", force: :cascade do |t|
    t.integer "note_id", null: false
    t.integer "area_id"
    t.string "name", null: false
    t.string "kind", null: false
    t.boolean "archived", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["area_id"], name: "index_projects_on_area_id"
    t.index ["note_id"], name: "index_projects_on_note_id", unique: true
  end

  create_table "push_keys", force: :cascade do |t|
    t.text "pem", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
  end

  create_table "push_subscriptions", force: :cascade do |t|
    t.string "endpoint_digest", null: false
    t.text "endpoint", null: false
    t.text "p256dh", null: false
    t.text "auth", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["endpoint_digest"], name: "index_push_subscriptions_on_endpoint_digest", unique: true
  end

  create_table "question_options", force: :cascade do |t|
    t.integer "question_id", null: false
    t.integer "position", null: false
    t.string "label", null: false
    t.string "value", null: false
    t.string "style"
    t.boolean "chosen", default: false, null: false
    t.index ["question_id", "position"], name: "index_question_options_on_question_id_and_position", unique: true
  end

  create_table "questions", force: :cascade do |t|
    t.integer "message_id", null: false
    t.string "key", null: false
    t.datetime "answered_at"
    t.datetime "delivered_at"
    t.datetime "closed_at"
    t.integer "position", default: 1, null: false
    t.text "text"
    t.string "outcome"
    t.text "result"
    t.index ["key"], name: "index_questions_on_key", unique: true
    t.index ["message_id", "position"], name: "index_questions_on_message_id_and_position", unique: true
    t.index ["message_id"], name: "index_questions_on_message_id"
  end

  create_table "readings", force: :cascade do |t|
    t.integer "log_entry_id", null: false
    t.string "book", null: false
    t.integer "percent", null: false
    t.integer "minutes"
    t.index ["log_entry_id"], name: "index_readings_on_log_entry_id", unique: true
  end

  create_table "settings", force: :cascade do |t|
    t.string "name", null: false
    t.string "value", null: false
    t.index ["name"], name: "index_settings_on_name", unique: true
  end

  create_table "sources", force: :cascade do |t|
    t.string "name", null: false
    t.datetime "read_at"
    t.datetime "failed_at"
    t.string "error"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["name"], name: "index_sources_on_name", unique: true
  end

  create_table "tasks", force: :cascade do |t|
    t.integer "project_id", null: false
    t.integer "position", null: false
    t.text "text", null: false
    t.text "description"
    t.string "status", null: false
    t.string "priority"
    t.string "recurrence"
    t.date "due_on"
    t.date "done_on"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["done_on"], name: "index_tasks_on_done_on"
    t.index ["due_on"], name: "index_tasks_on_due_on"
    t.index ["project_id"], name: "index_tasks_on_project_id"
    t.index ["status"], name: "index_tasks_on_status"
  end

  create_table "workouts", force: :cascade do |t|
    t.integer "log_entry_id", null: false
    t.string "kind", null: false
    t.integer "distance_m"
    t.integer "duration_s"
    t.index ["log_entry_id"], name: "index_workouts_on_log_entry_id", unique: true
  end

  add_foreign_key "attachments", "messages"
  add_foreign_key "brews", "coffees"
  add_foreign_key "coffees", "notes"
  add_foreign_key "command_aliases", "commands"
  add_foreign_key "days", "notes"
  add_foreign_key "event_edits", "calendars"
  add_foreign_key "events", "calendars"
  add_foreign_key "fill_ups", "log_entries"
  add_foreign_key "forecast_hours", "cities"
  add_foreign_key "job_helpers", "jobs"
  add_foreign_key "job_shots", "job_helpers"
  add_foreign_key "job_steps", "job_helpers"
  add_foreign_key "jobs", "channels"
  add_foreign_key "log_card_images", "images"
  add_foreign_key "log_card_images", "log_cards"
  add_foreign_key "log_cards", "log_entries"
  add_foreign_key "log_entries", "days"
  add_foreign_key "log_entry_tags", "log_entries"
  add_foreign_key "messages", "channels"
  add_foreign_key "projects", "notes"
  add_foreign_key "projects", "projects", column: "area_id"
  add_foreign_key "question_options", "questions"
  add_foreign_key "questions", "messages"
  add_foreign_key "readings", "log_entries"
  add_foreign_key "tasks", "projects"
  add_foreign_key "workouts", "log_entries"
end
