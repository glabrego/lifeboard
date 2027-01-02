# The device with the app that asks.
class Api::V1::AppDevicesController < Api::BaseController
  include OwnerOnly

  rescue_from(ActiveRecord::RecordInvalid) { render json: { error: "invalid" }, status: :unprocessable_content }

  def update
    AppDevice.keep(**%i[ token environment secret ].index_with { |name| params[name].to_s }, breaks_focus: params[:breaks_focus] == true)
    head :no_content
  end

  def destroy
    AppDevice.forget(params[:token])
    head :no_content
  end
end
