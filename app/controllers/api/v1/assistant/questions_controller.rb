class Api::V1::Assistant::QuestionsController < Api::V1::Assistant::BaseController
  # What came of a suggestion.
  def update
    outcome = params.expect(:outcome)
    return render(json: { error: "invalid" }, status: :unprocessable_content) unless Question::OUTCOMES.include?(outcome)

    Question.suggestions.find_by!(key: params[:key]).report(outcome, params[:result])
    head :no_content
  end

  def destroy
    Question.find_by!(key: params[:key]).close
    head :no_content
  end
end
