require "test_helper"

# The expected dates come from running the code of the Tasks plugin.
class Vault::RecurrenceTest < ActiveSupport::TestCase
  test "counts from the day it was due" do
    assert_dates "every day", "2030-01-10" => "2030-01-11", "2030-12-31" => "2031-01-01"
    assert_dates "every 3 days", "2030-01-30" => "2030-02-02"
    assert_dates "every 2 weeks", "2030-01-10" => "2030-01-24"
    assert_dates "every week on Monday, Friday", "2030-01-07" => "2030-01-11", "2030-01-11" => "2030-01-14", "2030-01-09" => "2030-01-11"
  end

  test "every two weeks skips the week in between, which starts on Monday" do
    assert_dates "every 2 weeks on Tuesday", "2030-01-08" => "2030-01-22", "2030-01-07" => "2030-01-08", "2030-01-13" => "2030-01-22"
    assert_dates "every 2 weeks on Monday, Thursday", "2030-01-07" => "2030-01-10", "2030-01-10" => "2030-01-21"
  end

  test "months without the day" do
    assert_dates "every month", "2030-01-10" => "2030-02-10", "2030-01-31" => "2030-02-28", "2028-01-30" => "2028-02-29", "2030-12-31" => "2031-01-31"
    assert_dates "every month on the 1st", "2030-01-01" => "2030-02-01", "2030-12-15" => "2031-01-01"
    assert_dates "every month on the 10th", "2030-01-10" => "2030-02-10", "2030-01-03" => "2030-01-10"
    assert_dates "every month on the 31st", "2030-01-31" => "2030-03-31"
    assert_dates "every 2 months on the 30th", "2030-12-30" => "2031-04-30"
    assert_dates "every 12 months", "2028-02-29" => "2029-02-28"
  end

  test "when done counts from the day it was done, late or early" do
    { "every day when done" => "2030-01-16", "every week on Monday, Friday when done" => "2030-01-18",
      "every 2 weeks on Tuesday when done" => "2030-01-29", "every month when done" => "2030-02-15" }.each do |rule, expected|
      [ "2030-01-02", "2030-01-15", "2030-01-20" ].each do |due_on|
        assert_equal expected, next_date(rule, due_on, done_on: "2030-01-15"), rule
      end
    end
  end

  test "doesn't guess any other rule" do
    [ nil, "", "every", "every 0 days", "every weekday", "every year", "every month on the last", "every month on the 32nd",
      "every month on the 1st Monday", "every week on Mon", "every day on Monday", "every week on the 1st", "every day at noon",
      "every day\nwhen done", "Every day", "every January on the 1st", "every 12 months on the 30th" ].each do |rule|
      assert_nil next_date(rule, "2030-02-10", done_on: "2030-02-10"), rule.inspect
    end
  end

  private
    def assert_dates(rule, dates)
      dates.each { |due_on, expected| assert_equal expected, next_date(rule, due_on, done_on: "2035-05-05"), "#{rule}, #{due_on}" }
    end

    def next_date(rule, due_on, done_on:)
      Vault::Recurrence.new(rule).next_date(due_on: Date.iso8601(due_on), done_on: Date.iso8601(done_on))&.iso8601
    end
end
