class Api::V1::ChangesController < Api::BaseController
  # Less than what devices wait for an answer.
  LONGEST_WAIT = 10

  # With "wait", as in an open conversation, the answer comes when there is news.
  def index
    since = params[:since].to_i
    Waiting.for(params[:wait].to_i.clamp(0, LONGEST_WAIT)) { Change.maximum(:id).to_i != since || params[:epoch] != Setting.epoch } if params[:wait]
    render json: ChangeFeed.new(epoch: params[:epoch], since:)
  end
end
