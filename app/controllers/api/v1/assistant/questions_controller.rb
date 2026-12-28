class Api::V1::Assistant::QuestionsController < Api::V1::Assistant::BaseController
  def destroy
    Question.find_by!(key: params[:key]).close
    head :no_content
  end
end
