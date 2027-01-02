# What a device needs to get notifications, and which channels have them.
class Api::V1::NotificationsController < Api::BaseController
  include OwnerOnly

  def show
    channels = Channel.lasting.order(:position).map { |channel| { id: channel.id, name: channel.name, notifies: channel.notifies, alert: channel.alert } }
    render json: { public_key: PushKey.current.public_key, app: AppleKey.exists?, channels: }
  end
end
