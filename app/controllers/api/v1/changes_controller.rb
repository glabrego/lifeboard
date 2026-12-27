class Api::V1::ChangesController < Api::BaseController
  def index
    render json: ChangeFeed.new(epoch: params[:epoch], since: params[:since].to_i)
  end
end
