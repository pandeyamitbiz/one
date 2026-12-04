export type ItemType = 'task' | 'decision' | 'conversation' | 'note'
export type ItemStatus = 'open' | 'done' | 'archived'
/** 0 = waiting for AI, 1 = AI sorted, waiting for you to confirm, 2 = confirmed */
export type SortState = 0 | 1 | 2

export interface DecisionOption {
  name: string
  pros: string[]
  cons: string[]
}

export interface DecisionData {
  question?: string
  options?: DecisionOption[]
  chosen?: string | null
  rationale?: string
  reviewOn?: string | null
  outcome?: string
}

export interface ConversationData {
  occurredAt?: string
  summary?: string
  actionItems?: string[]
}

export interface Item {
  id: string
  type: ItemType
  title: string
  body: string
  rawDump: string
  status: ItemStatus
  sortState: SortState
  dueAt: string | null
  remindAt: string | null
  priority: number
  recurrence: Recurrence | null
  tags: string[]
  people: string[]
  data: DecisionData & ConversationData & Record<string, unknown>
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type Recurrence = 'daily' | 'weekdays' | 'weekly' | 'monthly'

export type NewItem = Partial<Omit<Item, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>> & {
  title?: string
}

export interface ItemQuery {
  type?: ItemType
  status?: ItemStatus
  sortState?: SortState
  search?: string
  dueBefore?: string
  includeDeleted?: boolean
  onlyDeleted?: boolean
  limit?: number
}

export interface Attachment {
  id: string
  itemId: string | null
  name: string
  path: string
  mime: string
  size: number
  createdAt: string
}

export interface ChatSession {
  id: string
  title: string
  claudeSessionId: string | null
  createdAt: string
}

export interface ChatMessage {
  id: string
  sessionId: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
}

export interface Schedule {
  id: string
  name: string
  /** "HH:MM" local time */
  time: string
  /** days of week 0-6 (Sun-Sat); empty = every day */
  days: number[]
  prompt: string
  enabled: boolean
  lastRunAt: string | null
  lastResult: string | null
  createdAt: string
}

export interface MoodLog {
  id: string
  at: string
  /** -2 (very low) .. 2 (great) */
  mood: number | null
  /** 1..5 */
  energy: number | null
  /** 1..5 */
  stress: number | null
  sleepHours: number | null
  note: string
  source: 'checkin' | 'detected'
}

export interface ActivityEntry {
  id: string
  at: string
  action: string
  entity: string
  entityId: string
  summary: string
  undo: unknown
}

export interface Settings {
  claudePath: string
  approvedFolders: string[]
  hotkey: string
  wakeWordEnabled: boolean
  wakeWord: string
  voiceName: string
  /** Ziko's voice: female by default; Ziko can change it when asked */
  voiceGender: 'female' | 'male'
  /** Use natural online voices (falls back to Windows voices when offline) */
  naturalVoice: boolean
  language: 'auto' | 'en' | 'hi'
  backupFolder: string
  /** Shared folder (OneDrive, Syncthing...) used to keep One in sync with your phone or tablet */
  syncFolder: string
  startWithWindows: boolean
  sortModel: string
  chatModel: string
  /** Model for spoken conversations (fast by default) */
  voiceModel: string
  userName: string
  /** Let Ziko drive a Chrome window (open pages, read, click, type) on your behalf */
  computerEnabled: boolean
  /** Let Ziko see the whole screen and use the mouse/keyboard outside the browser (asks every time) */
  desktopInputEnabled: boolean
  /** Ziko speaks its replies out loud */
  voiceRepliesEnabled: boolean
  /** Allow the webcam for Scan */
  cameraEnabled: boolean
  /** Due-date reminders */
  remindersEnabled: boolean
  /** Desktop pop-up notifications (in-app toasts always show) */
  notificationsEnabled: boolean
  /** Scheduled jobs, including the daily briefing */
  schedulesEnabled: boolean
  /** Daily automatic backup */
  backupEnabled: boolean
  /** Let Ziko notice mood, energy and stress in what you write */
  moodTrackingEnabled: boolean
  /** Ziko speaks reminders, heads-ups and briefings out loud when they happen */
  proactiveSpeechEnabled: boolean
  /** Heads-up shortly before something timed is due */
  headsUpEnabled: boolean
  /** One nudge when something slips past its due time */
  overdueNudgesEnabled: boolean
  /** Hold alerts overnight and give one digest in the morning */
  quietHoursEnabled: boolean
  quietStart: string
  quietEnd: string
  /** Do not disturb until this time (ISO), or null */
  dndUntil: string | null
  theme: 'dark' | 'light' | 'system'
}

/** A question Ziko needs you to answer before it does something that sends, submits, pays, books or deletes. */
export interface ComputerConfirm {
  id: string
  /** Plain words: what is about to happen */
  summary: string
  /** Extra detail, e.g. the page and the text of the form */
  detail: string
  /** desktop = mouse/keyboard outside the browser; offers "allow for 5 minutes" */
  kind: 'browser' | 'desktop'
  at: string
}

export interface ComputerState {
  /** Ziko is (or just was) controlling the browser or screen in this chat */
  active: boolean
  stopped: boolean
  pending: ComputerConfirm | null
  /** Short description of the latest action, for the overlay */
  last: string
}

export type ZikoState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'working'
  | 'speaking'
  | 'done'
  | 'error'
  | 'reminder'
  | 'sleepy'
  | 'happy'
  | 'love'

export interface ClaudeHealth {
  ok: boolean
  version?: string
  path?: string
  error?: string
}
