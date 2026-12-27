module ApplicationHelper
  # The script updates it when the device's copy is known to be more recent.
  def data_time(time)
    return "data desconhecida" unless time

    tag.time(l(time, format: :short), datetime: time.iso8601, data: { as_of: true })
  end

  def quantity(value, unit)
    "#{number_with_precision(value, precision: 1, strip_insignificant_zeros: true)}\u00A0#{unit}" if value
  end
end
