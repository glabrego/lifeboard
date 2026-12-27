class HomeController < ApplicationController
  DAYS = 14

  def show
    @days = (Date.current - (DAYS - 1)..Date.current)
    @brews_by_day = Brew.since(@days.first).where(brewed_on: @days).group(:brewed_on).count
    @last_brew = Brew.includes(:coffee).chronological.last
  end
end
