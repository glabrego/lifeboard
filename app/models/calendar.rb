# A calendar in Google. One that only shares when he is busy has no titles or
# places, and nothing in it can be changed there.
class Calendar < ApplicationRecord
  include Synced

  KINDS = %w[ details busy ].freeze

  has_many :events, dependent: :destroy
  has_many :edits, class_name: "EventEdit", dependent: :destroy

  validates :kind, inclusion: { in: KINDS }
  validates :name, presence: true

  scope :for_devices, -> { all }
  scope :followed, -> { where(followed: true) }

  # Makes the calendars match the list from Google. Only new ones get a name and
  # are chosen for him, because he can change it all. One that is missing from the
  # list stays, until he stops following it.
  def self.replace_list(items)
    transaction do
      items.each do |item|
        calendar = find_or_initialize_by(external_id: item.fetch("id"))
        calendar.kind = item["accessRole"] == "freeBusyReader" ? "busy" : "details"
        if calendar.new_record?
          calendar.name = item["primary"] ? "Pessoal" : item["summaryOverride"] || item["summary"] || calendar.external_id
          # The others are usually about something else, such as holidays or races.
          calendar.followed = calendar.counts = item["primary"] || calendar.busy?
        end
        calendar.sync_token = nil if calendar.kind_changed?
        calendar.save!
      end
    end
  end

  def busy? = kind == "busy"

  def clear
    events.destroy_all
    keep_place(nil, read_in_full_at: nil)
  end

  # Where the next update continues from. Devices don't need it, so it isn't a
  # change for them.
  def keep_place(sync_token, **attributes) = update_columns(sync_token:, **attributes)

  def to_device = { id:, name:, kind:, counts: }
end
