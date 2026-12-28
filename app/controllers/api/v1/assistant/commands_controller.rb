# What can be typed after "/", as the assistant knows it.
class Api::V1::Assistant::CommandsController < Api::V1::Assistant::BaseController
  # The same name twice.
  rescue_from(ActiveRecord::RecordNotUnique) { invalid }

  # The whole list. An empty one is refused, because the assistant always has some.
  def update
    commands = params.expect(commands: [ [ :name, :kind, :description, :hint, { aliases: [] } ] ])
    return invalid if commands.size > Command::MOST

    Command.replace_list(commands.map { |command| command.to_h.symbolize_keys })
    head :no_content
  end

  private
    def invalid = render(json: { error: "invalid" }, status: :unprocessable_content)
end
