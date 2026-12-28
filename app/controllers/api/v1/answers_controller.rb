class Api::V1::AnswersController < Api::BaseController
  include OwnerOnly

  rescue_from(Question::Closed) { render json: { error: "closed" }, status: :conflict }

  def create
    question = Question.find_by(id: params[:question_id]) or return not_found
    option = question.options.find_by(id: params[:option_id]) or return not_found
    question.answer(option)
    head :no_content
  end
end
