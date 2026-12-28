# The subscription of the device that asks.
class Api::V1::PushSubscriptionsController < Api::BaseController
  include OwnerOnly

  rescue_from(ActiveRecord::RecordInvalid) { render json: { error: "invalid" }, status: :unprocessable_content }

  def update
    PushSubscription.keep(**%i[ endpoint p256dh auth ].index_with { |name| params[name].to_s })
    head :no_content
  end

  def destroy
    PushSubscription.forget(params[:endpoint])
    head :no_content
  end
end
