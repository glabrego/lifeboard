# What changed since a point in the sequence, for the copy each device keeps.
# See docs/decisions/0011-data-on-the-device.md
class ChangeFeed
  # Raise it when the shape of the data changes, together with SCHEMA in
  # web/src/lib/db.ts. Devices then get the new front end and start over.
  SCHEMA = 13
  COLLECTIONS = {
    days: Day, entries: LogEntry, coffees: Coffee, brews: Brew, projects: Project, tasks: Task,
    calendars: Calendar, events: Event, event_edits: EventEdit,
    channels: Channel, messages: Message, commands: Command, jobs: Job
  }.freeze

  def initialize(epoch: nil, since: 0, limit: 2000)
    @limit = limit
    @reset = epoch != Setting.epoch || since > latest
    @since = @reset ? 0 : since
  end

  def as_json(*)
    # One transaction, so the records match the point in the sequence.
    Change.transaction do
      changes = Change.where("id > ?", @since).order(:id).limit(@limit).to_a
      cursor = changes.last&.id || @since
      {
        schema: SCHEMA, epoch: Setting.epoch, reset: @reset, cursor:, more: cursor < latest,
        collections: COLLECTIONS.to_h { |name, model| [ name, collection(model, changes) ] },
        source: {
          read_at: Source.vault.read_at&.iso8601, failing: Source.vault.failing?,
          vault: Rails.configuration.x.vault_path.basename.to_s
        },
        google: Source.google.then { |google| { read_at: google.read_at&.iso8601, failing: google.failing? } },
        forecast: Forecast.to_device,
        assistant: { online: AssistantAccess.online? },
        backup: (Source.backup.then { |backup| { read_at: backup.read_at&.iso8601, failing: backup.failing? } } if Backup.folder)
      }
    end
  end

  private
    def latest = Change.maximum(:id) || 0

    def collection(model, changes)
      deleted, saved = changes.select { |change| change.record_type == model.name }.partition(&:deleted)
      deleted, saved = [ deleted, saved ].map { |part| part.map(&:record_id) }
      records = model.for_devices.where(id: saved)
      # What isn't for the devices anymore, such as a deleted channel, is gone for them.
      { saved: records.map(&:to_device), deleted: deleted + (saved - records.map(&:id)) }
    end
end
