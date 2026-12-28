// Only one thing plays at a time, also among the videos and audios of the messages.
export function pauseOthers(but?: EventTarget | null) {
  for (const media of document.querySelectorAll<HTMLMediaElement>("audio, video")) if (media !== but) media.pause()
}
