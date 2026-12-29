class Api::V1::CalendarsController < Api::BaseController
  include OwnerOnly

  # The name is his, and is never changed by Google. What he wrote stays when he
  # stops following a calendar.
  def update
    calendar = Calendar.find_by(id: params[:id]) or return not_found
    return render(json: { error: "invalid" }, status: :unprocessable_content) unless calendar.update(params.permit(:name, :followed, :counts))

    if calendar.saved_change_to_followed?
      calendar.followed ? ReadGoogleJob.perform_later : calendar.transaction { calendar.clear }
    end
    render json: calendar.to_device
  end
end
