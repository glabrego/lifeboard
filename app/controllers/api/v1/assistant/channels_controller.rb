class Api::V1::Assistant::ChannelsController < Api::V1::Assistant::BaseController
  # Repeated every few seconds, and only a change matters to the devices.
  # The end of a turn that he stopped comes with "stopped".
  def update
    channel = Channel.transaction { Channel.addressed(params[:key]).tap { |channel| channel.update!(working: params[:working] == true) } }
    channel.speak_answer if channel.saved_change_to_working?(from: true, to: false) && params[:stopped] != true
    news(channel.receiver)
    head :no_content
  end

  # What it is doing in the turn that is going on.
  def doing
    Channel.transaction { Channel.addressed(params[:key]).show(params[:doing].presence) }
    head :no_content
  end

  # What a temporary conversation is about.
  def title
    Channel.transaction { Channel.addressed(params[:key]).entitle(params[:title].to_s) }
    head :no_content
  end
end
