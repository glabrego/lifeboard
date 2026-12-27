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

ActiveRecord::Schema[8.1].define(version: 2026_12_27_150000) do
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

  create_table "changes", force: :cascade do |t|
    t.string "record_type", null: false
    t.integer "record_id", null: false
    t.boolean "deleted", default: false, null: false
    t.index ["record_type", "record_id"], name: "index_changes_on_record_type_and_record_id", unique: true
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

  create_table "notes", force: :cascade do |t|
    t.string "path", null: false
    t.string "digest", null: false
    t.json "problems", default: [], null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["path"], name: "index_notes_on_path", unique: true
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

  add_foreign_key "brews", "coffees"
  add_foreign_key "coffees", "notes"
end
