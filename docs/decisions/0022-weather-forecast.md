# 0022. Show the weather for the next hours

- Status: Accepted
- Date: 2026-12-27

## Context

The home screen shows the weather line of the daily note: the cities of the day,
the lowest and highest temperature, and an icon. It doesn't say when it will rain,
which is what matters to decide the day. Lifeboard has to find that out by itself
(0004), and the log has to stay on the first screen (0013).

## Decision

- On the home screen, the weather line gives way to one line about the next 12
  hours: the city, the temperature now and when it rains. It opens to show each
  hour. Other days keep the line of their note.
- The city is the last one in the weather line of the latest daily note, so it
  follows a trip. The vault stays the only place where it is written (0007), and
  the location of the phone isn't used.
- The forecast comes from [Open-Meteo](https://open-meteo.com), which needs no
  account. It gets only the coordinates of the city.
- A city is looked up once, by exact name and country, because many cities share a
  name. The forecast is read every hour. A new city or a failure is noticed within
  ten minutes.
- Only the next 48 hours are stored, in `cities` and `forecast_hours`. The history
  of the weather is already in the notes.
- The whole forecast is sent with every update (0011), and not as records that
  change. It is small, and replaced as a whole.
- Offline, the device goes on with the hours it has. When they no longer cover the
  next 12, or the city isn't found, the line of the note comes back.

## Consequences

- A trip shows up when the note says so, not when he arrives.
- A city whose name Open-Meteo doesn't know has no forecast.
- Rain is announced from a chance of 50% and 0.1 mm in the hour, which is a choice
  of this project.
- Open-Meteo is free for non-commercial use and asks for credit, which is next to
  the hours.
