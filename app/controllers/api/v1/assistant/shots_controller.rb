# A picture of a helper, sent after the job that has its key.
class Api::V1::Assistant::ShotsController < Api::V1::Assistant::BaseController
  include RefusesFiles

  def update
    shot = JobShot.joins(helper: :job).find_by!(key: params[:key], jobs: { key: params[:job_key] })
    content = request.body.read(JobShot::LARGEST + 1).to_s
    raise Attachment::Refused, "too_large" if content.bytesize > JobShot::LARGEST

    shot.take(content)
    head :no_content
  end
end
