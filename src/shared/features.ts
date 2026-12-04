import type { Settings } from './types'

/** Settings keys that are plain on/off switches. */
export type FeatureKey = {
  [K in keyof Settings]: Settings[K] extends boolean ? K : never
}[keyof Settings]

export type FeatureGroup = 'Voice' | 'Computer' | 'Awareness' | 'Automation'

export interface Feature {
  key: FeatureKey
  label: string
  /** one friendly sentence */
  help: string
  group: FeatureGroup
  /** icon name from components/Icon */
  icon: string
  /** turning it on gives Ziko more reach, so show a heads-up */
  sensitive?: boolean
  /** short words for Ctrl+K */
  keywords?: string
}

/** Every on/off feature, in the order shown. One list drives the Features page, the tray menu and Ctrl+K. */
export const FEATURES: Feature[] = [
  { key: 'wakeWordEnabled', label: 'Hey Ziko wake word', help: 'Listens for “Hey Ziko” using the mic. Detected on this laptop.', group: 'Voice', icon: 'mic', keywords: 'microphone listen hands free' },
  { key: 'voiceRepliesEnabled', label: 'Ziko speaks replies', help: 'Ziko reads its answers out loud.', group: 'Voice', icon: 'speaker', keywords: 'talk sound tts mute' },
  { key: 'naturalVoice', label: 'Natural human voice', help: 'Nicer online voice (needs internet). Falls back to Windows voices offline.', group: 'Voice', icon: 'wave', keywords: 'tts online' },
  { key: 'computerEnabled', label: 'Browser control', help: 'Ziko can use its own Chrome window. Anything that sends, books, pays or deletes asks you first.', group: 'Computer', icon: 'globe', sensitive: true, keywords: 'chrome web browse' },
  { key: 'desktopInputEnabled', label: 'Screen and mouse control', help: 'Ziko can see the screen and use the mouse and keyboard in other apps. Asks every time.', group: 'Computer', icon: 'cursor', sensitive: true, keywords: 'desktop screenshot' },
  { key: 'cameraEnabled', label: 'Webcam scanning', help: 'Lets Scan use the webcam to read documents and receipts.', group: 'Computer', icon: 'camera', keywords: 'scan video' },
  { key: 'moodTrackingEnabled', label: 'Mood tracking', help: 'Ziko notices how you feel from what you write and shows it on Mind.', group: 'Awareness', icon: 'heart', keywords: 'feelings stress energy sleep' },
  { key: 'remindersEnabled', label: 'Reminders', help: 'Nudges you when a task is due.', group: 'Automation', icon: 'bell', keywords: 'due alerts' },
  { key: 'proactiveSpeechEnabled', label: 'Ziko speaks alerts', help: 'Reminders, heads-ups and the briefing are read out loud when they happen, even if the window is hidden.', group: 'Automation', icon: 'speaker', keywords: 'proactive wake auto voice' },
  { key: 'headsUpEnabled', label: 'Heads-up before things are due', help: 'A nudge about 15 minutes before something with a time is due.', group: 'Automation', icon: 'clock', keywords: 'upcoming meeting soon event' },
  { key: 'overdueNudgesEnabled', label: 'Nudge when something is overdue', help: 'One gentle nudge when a task slips past its due time.', group: 'Automation', icon: 'bell', keywords: 'late missed' },
  { key: 'quietHoursEnabled', label: 'Quiet hours', help: 'Holds alerts overnight (default 22:00 to 07:00) and gives one digest when quiet ends.', group: 'Automation', icon: 'inbox', keywords: 'night sleep silent dnd' },
  { key: 'notificationsEnabled', label: 'Desktop notifications', help: 'Windows pop-ups. Off keeps messages inside the app only.', group: 'Automation', icon: 'inbox', keywords: 'popups toast' },
  { key: 'schedulesEnabled', label: 'Schedules and daily briefing', help: 'Runs your scheduled jobs, such as the morning briefing.', group: 'Automation', icon: 'clock', keywords: 'recurring automations morning' },
  { key: 'backupEnabled', label: 'Daily backup', help: 'Copies your data to the backup folder once a day.', group: 'Automation', icon: 'save', keywords: 'export sync' }
]

export const FEATURE_GROUPS: FeatureGroup[] = ['Voice', 'Computer', 'Awareness', 'Automation']

export function featureByKey(k: string): Feature | undefined {
  return FEATURES.find((f) => f.key === k)
}
