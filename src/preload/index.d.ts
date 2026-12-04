import type {
  ActivityEntry, Attachment, ComputerState, ChatMessage, ChatSession, ClaudeHealth, Item, ItemQuery, MoodLog, NewItem, Schedule, Settings
} from '../shared/types'

type Off = () => void

export interface OneApi {
  items: {
    list(q?: ItemQuery): Promise<Item[]>
    get(id: string): Promise<Item | null>
    create(input: NewItem): Promise<Item>
    capture(text: string, filePaths?: string[]): Promise<Item>
    update(id: string, patch: NewItem): Promise<Item>
    remove(id: string): Promise<void>
    restore(id: string): Promise<void>
    resort(id: string): Promise<Item | null>
  }
  activity: { list(): Promise<ActivityEntry[]>; undo(id: string): Promise<string> }
  attachments: {
    add(paths: string[], itemId: string | null): Promise<Attachment[]>
    pick(itemId: string | null): Promise<Attachment[]>
    list(itemId?: string): Promise<Attachment[]>
    open(path: string): Promise<string>
    remove(id: string): Promise<void>
  }
  scan: { image(dataUrl: string): Promise<Item>; file(path: string): Promise<Item> }
  chat: {
    sessions(): Promise<ChatSession[]>
    create(title?: string): Promise<ChatSession>
    messages(id: string): Promise<ChatMessage[]>
    remove(id: string): Promise<void>
    send(sessionId: string, text: string, fast?: boolean): Promise<string>
    stop(sessionId: string): Promise<void>
    onDelta(cb: (sessionId: string, delta: string) => void): Off
  }
  schedules: {
    list(): Promise<Schedule[]>
    save(s: Partial<Schedule> & { name: string; time: string; prompt: string }): Promise<Schedule>
    remove(id: string): Promise<void>
    run(id: string): Promise<string>
  }
  mood: {
    add(m: Omit<MoodLog, 'id' | 'at' | 'source'>): Promise<MoodLog>
    list(sinceIso?: string): Promise<MoodLog[]>
    remove(id: string): Promise<void>
  }
  tts: { synth(text: string): Promise<Uint8Array | null> }
  computer: {
    state(): Promise<ComputerState>
    answer(id: string, decision: 'allow' | 'allow5' | 'deny'): Promise<boolean>
    stop(): Promise<void>
    openChrome(url?: string): Promise<boolean>
  }
  settings: { get(): Promise<Settings>; set(patch: Partial<Settings>): Promise<Settings> }
  claude: { health(): Promise<ClaudeHealth> }
  briefing(): Promise<string>
  sync: { now(): Promise<string> }
  backup: { now(): Promise<string | null>; exportJson(): Promise<string | null>; importJson(): Promise<boolean> }
  folders: { pick(): Promise<string | null> }
  notifyDesktop(title: string, body: string): Promise<void>
  app: { openMain(route?: string): Promise<void>; hideCapture(): Promise<void>; paths(): Promise<Record<string, string>> }
  filePath(f: File): string
  on: {
    dataChanged(cb: () => void): Off
    ziko(cb: (state: string) => void): Off
    nav(cb: (route: string) => void): Off
    notify(cb: (n: { title: string; body: string }) => void): Off
    settingsChanged(cb: () => void): Off
    computer(cb: (s: ComputerState) => void): Off
    captureFocus(cb: () => void): Off
    wakeAlert(cb: (a: { kind: string; title: string; body: string; say?: string }) => void): Off
    resume(cb: () => void): Off
  }
}

declare global {
  interface Window {
    one: OneApi
  }
}
