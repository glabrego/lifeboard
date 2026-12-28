# Changes to one event. What belongs to Google is changed there first, and what
# is only his is kept here.
class Api::V1::EventsController < Api::BaseController
  include OwnerOnly

  STATUSES = {
    "changed" => :conflict, "deleted" => :conflict,
    "unreachable" => :failed_dependency, "rate_limited" => :failed_dependency, "revoked" => :failed_dependency
  }.freeze
  rescue_from(Google::Error) { |error| render json: { error: error.code }, status: STATUSES.fetch(error.code, :unprocessable_content) }

  before_action :find_event

  # Asked when the form opens.
  def show = render(json: Google::EventChange.new(@event).conditions)

  def update
    series = params[:scope] == "series"
    if params[:changes].present?
      raise Google::Error, "read_only" if @event.calendar.busy?

      Google::EventChange.new(@event).apply(moments(:changes), shown: moments(:shown), series:)
      # The other days of the series, without waiting for them.
      ReadGoogleJob.perform_later if series
    end
    edit(series ? "" : @event.external_id)
    head :no_content
  end

  private
    def find_event
      @event = Event.find_by(id: params[:id]) or render(json: { error: "deleted" }, status: :not_found)
    end

    def moments(name) = params.fetch(name, {}).permit(:title, :location, :starts_at, :ends_at).to_h.symbolize_keys

    # Where Google has a title and a place, only the note is his.
    def edit(external_id)
      written = params.fetch(:edit, {}).permit(*(@event.calendar.busy? ? %i[ title location note ] : %i[ note ]))
      @event.edit(external_id).write(written) if written.present?
    end
end
