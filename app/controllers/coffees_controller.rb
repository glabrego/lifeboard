class CoffeesController < ApplicationController
  def index
    @coffees = Coffee.recent_first
    @brews = Brew.includes(:coffee).chronological.to_a.reverse
    @problems = Note.all.sum { |note| note.problems.size }
  end

  def show
    @coffee = Coffee.includes(:note, :brews).find(params[:id])
    @brews = @coffee.brews.sort_by { |brew| [ brew.brewed_on, brew.position ] }
  end
end
