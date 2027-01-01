# What the assistant is working on.
class Api::V1::Assistant::JobsController < Api::V1::Assistant::BaseController
  # The whole job, at every change. The answer says which pictures are still missing.
  def update
    job = Job.report(params[:key], **about, helpers:)
    render json: { missing: job.missing_shots }
  end

  private
    # What isn't there is empty, because this is all of it.
    def about
      { channel: params.expect(:channel), title: params[:title].to_s, note: params[:note].presence&.to_s, problem: params[:problem] == true,
        started_at: params[:started_at], ended_at: params[:ended_at] }
    end

    def helpers
      params.expect(helpers: [ [ :name, :state, :now, :now_at, :after, :started_at, steps: [ %i[ name minutes done_at ] ], shots: [] ] ])
        .map { |helper| { now: nil, now_at: nil, started_at: nil, **helper.to_h.deep_symbolize_keys, after: helper[:after] == true } }
    end
end
