import { contextBridge, ipcRenderer, webUtils } from 'electron'

const invoke = (ch: string) => (...args: unknown[]) => ipcRenderer.invoke(ch, ...args)
const on = (ch: string) => (cb: (...args: any[]) => void) => {
  const fn = (_e: unknown, ...args: any[]): void => cb(...args)
  ipcRenderer.on(ch, fn)
  return () => ipcRenderer.removeListener(ch, fn)
}

const api = {
  items: {
    list: invoke('items:list'),
    get: invoke('items:get'),
    create: invoke('items:create'),
    capture: invoke('items:capture'),
    update: invoke('items:update'),
    remove: invoke('items:delete'),
    restore: invoke('items:restore'),
    resort: invoke('items:resort')
  },
  activity: { list: invoke('activity:list'), undo: invoke('activity:undo') },
  attachments: {
    add: invoke('attachments:add'),
    pick: invoke('attachments:pick'),
    list: invoke('attachments:list'),
    open: invoke('attachments:open'),
    remove: invoke('attachments:delete')
  },
  scan: { image: invoke('scan:image'), file: invoke('scan:file') },
  chat: {
    sessions: invoke('chat:sessions'),
    create: invoke('chat:new'),
    messages: invoke('chat:messages'),
    remove: invoke('chat:delete'),
    send: invoke('chat:send'),
    stop: invoke('chat:stop'),
    onDelta: on('chat:delta')
  },
  schedules: {
    list: invoke('schedules:list'),
    save: invoke('schedules:save'),
    remove: invoke('schedules:delete'),
    run: invoke('schedules:run')
  },
  mood: { add: invoke('mood:add'), list: invoke('mood:list'), remove: invoke('mood:delete') },
  computer: {
    state: invoke('computer:state'),
    answer: invoke('computer:answer'),
    stop: invoke('computer:stop'),
    openChrome: invoke('computer:openChrome')
  },
  settings: { get: invoke('settings:get'), set: invoke('settings:set') },
  tts: { synth: invoke('tts:synth') },
  claude: { health: invoke('claude:health') },
  briefing: invoke('briefing:run'),
  sync: { now: invoke('sync:now') },
  backup: { now: invoke('backup:now'), exportJson: invoke('backup:export'), importJson: invoke('backup:import') },
  folders: { pick: invoke('folders:pick') },
  notifyDesktop: invoke('wake:notify'),
  app: { openMain: invoke('app:openMain'), hideCapture: invoke('capture:hide'), paths: invoke('app:paths') },
  filePath: (f: File): string => webUtils.getPathForFile(f),
  on: {
    dataChanged: on('data:changed'),
    ziko: on('ziko:state'),
    nav: on('nav'),
    notify: on('notify'),
    settingsChanged: on('settings:changed'),
    computer: on('computer:state'),
    captureFocus: on('capture:focus'),
    wakeAlert: on('wake:alert'),
    resume: on('power:resume')
  }
}

contextBridge.exposeInMainWorld('one', api)
export type OneApi = typeof api
