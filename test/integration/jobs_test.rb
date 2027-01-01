require "test_helper"
require_relative "../support/file_helper"

# What the assistant is working on, as it sends it and as the devices get it.
class JobsTest < ActionDispatch::IntegrationTest
  include FileHelper

  SHOT = "0123456789abcdef" * 2
  START = "2030-01-10T13:00:00.000Z"

  setup do
    @main = Channel.add("geral", "Geral")
    @garden = Channel.add("horta", "Horta")
    @token = { "Authorization" => "Bearer #{AssistantAccess.issue}" }
  end

  test "gets to the devices as it was sent" do
    steps = [ { name: "Medir", minutes: 20, done_at: "2030-01-10T13:18:00.000Z" }, { name: "Cavar", minutes: nil, done_at: nil } ]
    report helpers: [ helper(now: "Medindo o terreno", now_at: "2030-01-10T13:20:00.000Z", steps:), helper("Dobby", state: "waiting", after: true, started_at: nil) ],
      note: "O disco está quase cheio. Estou liberando espaço.", problem: true
    assert_response :success
    assert_equal({ "missing" => [] }, response.parsed_body)

    first, second = JobHelper.order(:position).ids
    assert_equal({
      id: Job.sole.id, channel_id: @garden.id, title: "Horta nova, etapa 1", started_at: START, ended_at: nil,
      note: "O disco está quase cheio. Estou liberando espaço.", problem: true,
      helpers: [
        { id: first, name: "Canteiros", state: "working", now: "Medindo o terreno", now_at: "2030-01-10T13:20:00.000Z", after: false, started_at: START, steps:, shots: [] },
        { id: second, name: "Dobby", state: "waiting", now: nil, now_at: nil, after: true, started_at: nil, steps: [], shots: [] }
      ]
    }.deep_stringify_keys, jobs["saved"].sole)
    assert_equal 13, response.parsed_body["schema"]
  end

  test "the same job again changes nothing, and a change in any part does" do
    helpers = [ helper(steps: [ step, step("Cavar", nil) ]), helper("Mudas") ]
    report(helpers:)
    ids = JobHelper.order(:position).ids
    assert_no_difference(-> { Change.maximum(:id) }) { 2.times { report(helpers:) } }

    [
      [ helper(steps: [ step(done_at: START), step("Cavar", nil) ]), helper("Mudas") ],
      [ helper(steps: [ step(done_at: START), step("Cavar", 30) ]), helper("Mudas") ],
      [ helper(steps: [ step(done_at: START) ]), helper("Mudas") ],
      [ helper(steps: [ step(done_at: START) ]), helper("Mudas", now: "Regando") ],
      [ helper("Mudas", now: "Regando"), helper(steps: [ step(done_at: START) ]) ]
    ].each do |helpers|
      cursor = Change.maximum(:id)
      report(helpers:)
      assert_response :success
      saved = jobs(cursor)["saved"].sole
      assert_equal helpers.pluck(:name), saved["helpers"].pluck("name")
      assert_equal helpers.map { |helper| helper[:steps].map { |step| step.values_at(:name, :minutes, :done_at) } },
        saved["helpers"].map { |helper| helper["steps"].map { |step| step.values_at("name", "minutes", "done_at") } }
      assert_no_difference(-> { Change.maximum(:id) }) { report(helpers:) }
    end
    # Each one is the same as before, wherever it is.
    assert_equal ids.reverse, JobHelper.order(:position).ids

    report(helpers: [ helper("Mudas") ], ended_at: START)
    assert_equal [ [ "Mudas" ], START ], jobs["saved"].sole.then { |job| [ job["helpers"].pluck("name"), job["ended_at"] ] }
    assert_equal [ 1, 1, 0 ], [ Job.count, JobHelper.count, JobStep.count ]
  end

  test "refuses what isn't a job, and keeps the one that it had" do
    report
    before = Job.sole.to_device
    [
      { title: "" }, { title: "a" * 101 }, { started_at: nil }, { started_at: "ontem" }, { note: "a" * 501 }, { helpers: [] }, { helpers: nil }, { helpers: "Dobby" },
      { helpers: [ helper(state: "dormindo") ] }, { helpers: [ helper("") ] }, { helpers: [ helper, helper ] }, { helpers: [ helper(now: "a" * 201) ] },
      { helpers: Array.new(13) { |i| helper("Agente #{i}") } }, { helpers: [ helper(steps: [ step ] * 13) ] }, { helpers: [ helper(steps: [ step("Medir", 0) ]) ] },
      { helpers: [ helper("Outro"), helper(steps: [ step("") ]) ] }, { helpers: [ helper(shots: [ "../a" ]) ] },
      { helpers: [ helper(shots: Array.new(7) { SecureRandom.hex(16) }) ] }, { channel: nil }
    ].each do |wrong|
      assert_no_difference(-> { Change.maximum(:id) }, wrong.inspect) { report(**wrong) }
      assert_response :unprocessable_content, wrong.inspect
    end
    assert_equal before, Job.sole.to_device
    put "/api/v1/assistant/jobs/Horta_nova", params: { channel: "horta", title: "a", started_at: START, helpers: [ helper ] }, headers: @token, as: :json
    assert_response :unprocessable_content
  end

  test "a picture comes after its job, once, and goes away with it" do
    report helpers: [ helper(shots: [ SHOT ]) ]
    assert_equal({ "missing" => [ SHOT ] }, response.parsed_body)
    assert_equal [], shown_shots
    cursor = Change.maximum(:id)
    send_shot photo(1600, 1200, format: "png")
    assert_response :no_content
    digest = jobs(cursor)["saved"].sole["helpers"].sole["shots"].sole
    get "/api/v1/images/#{digest}.webp"
    assert_response :success
    assert_equal "image/webp", response.content_type
    assert_equal [ 1, 960 ], [ stored.size, Open3.capture2("magick", "identify", "-format", "%w", stored.sole.to_s).first.to_i ]

    assert_no_difference(-> { Change.maximum(:id) }) do
      send_shot photo(40, 30)
      report helpers: [ helper(shots: [ SHOT ]) ]
    end
    assert_equal({ "missing" => [] }, response.parsed_body)
    # What cleans the images of the vault and the files of the messages doesn't take it.
    old = 2.days.ago.to_time
    stored.sole.utime(old, old)
    Image.delete_unused
    DeleteOldFilesJob.perform_now
    assert_equal [ digest ], shown_shots
    assert_equal 1, stored.size

    report helpers: [ helper ]
    assert_empty stored
    get "/api/v1/images/#{digest}.webp"
    assert_response :not_found
  end

  test "refuses a picture that isn't one, or that no job has" do
    report helpers: [ helper(shots: [ SHOT ]) ]
    [ PDF, VIDEO, "", "<svg xmlns='http://www.w3.org/2000/svg'/>" ].each do |content|
      send_shot content
      assert_response :unprocessable_content
    end
    send_shot "a" * (JobShot::LARGEST + 1)
    assert_response :content_too_large
    send_shot photo(40, 30), key: "f" * 32
    assert_response :not_found
    send_shot photo(40, 30), job: "outra"
    assert_response :not_found
    assert_equal [ [], [] ], [ stored, shown_shots ]
  end

  test "a deleted channel takes its jobs away, and they don't come back" do
    report helpers: [ helper(shots: [ SHOT ]) ]
    send_shot photo(40, 30)
    report "outra", channel: "geral"
    gone = Job.find_by!(key: "horta-nova").id
    cursor = Change.maximum(:id)
    delete "/api/v1/channels/#{@garden.id}", headers: OWNER
    assert_equal [ gone ], jobs(cursor)["deleted"]
    assert_equal [ "outra" ], Job.pluck(:key)
    assert_empty stored

    report
    assert_response :not_found
    report channel: "nenhum"
    assert_response :not_found
    assert_equal 1, Job.count
  end

  test "stays for 30 days after its end" do
    freeze_time
    report "aberta", helpers: [ helper(shots: [ SHOT ]) ]
    report "acabada", helpers: [ helper ], ended_at: Time.current.iso8601(3)
    ended = Job.find_by!(key: "acabada").id
    travel 30.days - 1.minute
    assert_no_difference(-> { Change.maximum(:id) }) { DeleteOldFilesJob.perform_now }
    travel 1.minute
    cursor = Change.maximum(:id)
    DeleteOldFilesJob.perform_now
    assert_equal [ ended ], jobs(cursor)["deleted"]
    assert_equal [ "aberta" ], Job.pluck(:key)
  end

  test "only the assistant reports, from the same machine" do
    [ {}, OWNER, @token.merge("X-Forwarded-For" => "100.64.0.1") ].each do |headers|
      put "/api/v1/assistant/jobs/horta-nova", params: { channel: "horta" }, headers:, as: :json
      assert_response :forbidden
      put "/api/v1/assistant/jobs/horta-nova/shots/#{SHOT}", params: "a", headers: headers
      assert_response :forbidden
    end
    assert_equal 0, Job.count
  end

  private
    def report(key = "horta-nova", **about)
      put "/api/v1/assistant/jobs/#{key}", params: { channel: "horta", title: "Horta nova, etapa 1", started_at: START, ended_at: nil, note: nil, problem: false, helpers: [ helper ], **about }, headers: @token, as: :json
    end

    def helper(name = "Canteiros", **about) = { name:, state: "working", now: nil, now_at: nil, after: false, started_at: START, steps: [], shots: [], **about }
    def step(name = "Medir", minutes = 20, done_at: nil) = { name:, minutes:, done_at: }

    def send_shot(content, key: SHOT, job: "horta-nova")
      put "/api/v1/assistant/jobs/#{job}/shots/#{key}", params: content, headers: @token.merge("Content-Type" => "application/octet-stream")
    end

    def jobs(since = 0)
      get "/api/v1/changes", params: { epoch: Setting.epoch, since: }
      response.parsed_body["collections"]["jobs"]
    end

    def shown_shots = jobs["saved"].sole["helpers"].sole["shots"]
    def stored = Rails.configuration.x.files_path.glob("**/*").select(&:file?)
end
