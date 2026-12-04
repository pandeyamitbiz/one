import { useEffect, useState, type ReactElement } from 'react'
import type { Item } from '@shared/types'
import { navigate, useRoute } from './lib/router'
import { setZiko, store, toast, useApp } from './lib/store'
import { useData } from './lib/hooks'
import { ItemEditor, Toasts, ZikoDock } from './components/ui'
import { Palette } from './components/Palette'
import { FocusBar } from './components/FocusBar'
import { Plan } from './pages/Plan'
import { Review } from './pages/Review'
import { Ziko } from './ziko/Ziko'
import { voice } from './voice/controller'
import { focus } from './lib/focus'
import { clearVoiceCache, setPreferredVoice } from './voice/tts'
import type { ZikoState } from '@shared/types'
import { Today } from './pages/Today'
import { Inbox, Library, Search } from './pages/Lists'
import { Ask } from './pages/Ask'
import { Mind } from './pages/Mind'
import { Schedules } from './pages/Schedules'
import { Scan } from './pages/Scan'
import { Activity, Files } from './pages/Activity'
import { Settings } from './pages/Settings'
import { Capture } from './pages/Capture'
import { Overlay } from './pages/Overlay'
import { speak, stopSpeaking } from './voice/tts'
import { Features } from './pages/Features'
import { Icon } from './components/Icon'
import { QuickToggles } from './components/QuickToggles'
import { applyTheme } from './lib/features'

const NAV: { path: string; label: string; ico: string; key?: string }[] = [
  { path: '/', label: 'Today', ico: 'sun', key: '1' },
  { path: '/plan', label: 'Plan', ico: 'calendar', key: '2' },
  { path: '/inbox', label: 'Inbox', ico: 'inbox', key: '3' },
  { path: '/ask', label: 'Ask Ziko', ico: 'chat', key: '4' },
  { path: '/tasks', label: 'Tasks', ico: 'check', key: '5' },
  { path: '/decisions', label: 'Decisions', ico: 'scale' },
  { path: '/conversations', label: 'Conversations', ico: 'people' },
  { path: '/notes', label: 'Notes', ico: 'note' },
  { path: '/mind', label: 'Mind', ico: 'heart' },
  { path: '/review', label: 'Review', ico: 'chart' },
  { path: '/schedules', label: 'Schedules', ico: 'clock' },
  { path: '/scan', label: 'Scan', ico: 'camera' },
  { path: '/files', label: 'Files', ico: 'paperclip' },
  { path: '/search', label: 'Search', ico: 'search' },
  { path: '/activity', label: 'Activity', ico: 'undo' }
]

async function loadSettings(): Promise<void> {
  const s = await window.one.settings.get()
  if (store.get().settings?.voiceGender !== s.voiceGender) clearVoiceCache()
  store.set({ settings: s })
  setPreferredVoice(s.voiceName)
  applyTheme(s.theme)
  if (!s.voiceRepliesEnabled) stopSpeaking()
  if (!location.hash.startsWith('#/capture') && !location.hash.startsWith('#/overlay')) voice.configure({ wakeEnabled: s.wakeWordEnabled, wakeWord: s.wakeWord, language: s.language })
}

async function loadMood(): Promise<void> {
  const logs = await window.one.mood.list(new Date(Date.now() - 2 * 86400000).toISOString())
  store.set({ mood: logs[logs.length - 1] ?? null })
}

function useBridge(): void {
  useEffect(() => {
    void loadSettings()
    void loadMood()
    const offs = [
      window.one.on.dataChanged(() => {
        store.set({ version: store.get().version + 1 })
        void loadMood()
      }),
      window.one.on.ziko((s) => setZiko(s as ZikoState)),
      window.one.on.nav((r) => navigate(r)),
      window.one.on.notify((n) => toast(`${n.title}: ${n.body}`)),
      window.one.on.settingsChanged(() => void loadSettings())
    ]
    // Ziko says out loud what it wants to do, so you can answer on the card (only in the main window).
    if (!location.hash.startsWith('#/overlay') && !location.hash.startsWith('#/capture')) {
      let asked = ''
      // Ziko wakes by itself: speak reminders, heads-ups and briefings, even while the window is hidden in the tray.
      offs.push(
        window.one.on.wakeAlert((a) => {
          if (!a.say || !store.get().settings?.voiceRepliesEnabled) return
          const busy = ['listening', 'transcribing', 'thinking', 'speaking'].includes(store.get().voiceMode)
          if (busy || focus.get()) return // mid-conversation or in a focus session: toast only
          void speak(a.say).catch(() => undefined)
        }),
        window.one.on.resume(() => {
          void voice.recover()
          focus.check()
        })
      )
      offs.push(
        window.one.on.computer((st) => {
          if (st.pending && st.pending.id !== asked) {
            asked = st.pending.id
            void speak(`${st.pending.summary}. Please tap Yes or No on the card.`).catch(() => undefined)
          }
        })
      )
    }
    return () => offs.forEach((o) => o())
  }, [])
}

function Page({ path, query }: { path: string; query: URLSearchParams }): ReactElement {
  switch (path) {
    case '/plan':
      return <Plan />
    case '/review':
      return <Review />
    case '/inbox':
      return <Inbox />
    case '/ask':
      return <Ask startVoice={query.get('voice') === '1'} prefill={query.get('q') ?? undefined} />
    case '/tasks':
      return <Library type="task" />
    case '/decisions':
      return <Library type="decision" />
    case '/conversations':
      return <Library type="conversation" />
    case '/notes':
      return <Library type="note" />
    case '/mind':
      return <Mind />
    case '/schedules':
      return <Schedules />
    case '/scan':
      return <Scan />
    case '/files':
      return <Files />
    case '/search':
      return <Search />
    case '/activity':
      return <Activity />
    case '/features':
      return <Features />
    case '/settings':
      return <Settings />
    default:
      return <Today />
  }
}

export function App(): ReactElement {
  useBridge()
  const { path, query } = useRoute()
  const ziko = useApp((s) => s.ziko)
  const mood = useApp((s) => s.mood)
  const [palette, setPalette] = useState(false)
  const [opened, setOpened] = useState<Item | null>(null)
  const [inbox] = useData(() => window.one.items.list({ sortState: 1 }), [], [] as Item[])

  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      } else if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault()
        navigate('/features')
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        navigate('/settings')
      } else if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const n = NAV.find((x) => x.key === e.key)
        if (n) {
          e.preventDefault()
          navigate(n.path)
        }
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (path === '/capture') return <Capture />
  if (path === '/overlay') return <Overlay />

  return (
    <div className="app">
      <nav className="side" aria-label="Main">
        <div className="brand">
          <Ziko state={ziko} size={38} mood={mood} />
          <div>
            One<small>with Ziko</small>
          </div>
        </div>
        {NAV.map((n) => (
          <button key={n.path} className={`nav${path === n.path ? ' on' : ''}`} aria-current={path === n.path ? 'page' : undefined} title={n.key ? `${n.label} (Alt+${n.key})` : n.label} onClick={() => navigate(n.path)}>
            <Icon name={n.ico} />
            {n.label}
            {n.path === '/inbox' && inbox.length > 0 && <span className="count">{inbox.length}</span>}
          </button>
        ))}
        <button className="nav" onClick={() => setPalette(true)} title="Search or jump anywhere">
          <Icon name="command" />Quick find<span className="count" style={{ background: 'var(--panel2)', color: 'var(--muted)' }}>Ctrl+K</span>
        </button>
        <div className="spacer" />
        <QuickToggles />
        <button className={`nav${path === '/features' ? ' on' : ''}`} aria-current={path === '/features' ? 'page' : undefined} title="Features (Ctrl+/)" onClick={() => navigate('/features')}>
          <Icon name="sliders" />Features
        </button>
        <button className={`nav${path === '/settings' ? ' on' : ''}`} aria-current={path === '/settings' ? 'page' : undefined} title="Settings (Ctrl+,)" onClick={() => navigate('/settings')}>
          <Icon name="settings" />Settings
        </button>
      </nav>
      <main className="main">
        <div className="page-fade" key={path}>
          <Page path={path} query={query} />
        </div>
      </main>
      {path !== '/ask' && <ZikoDock />}
      <FocusBar />
      {palette && <Palette onClose={() => setPalette(false)} onOpenItem={setOpened} />}
      {opened && <ItemEditor item={opened} onClose={() => setOpened(null)} />}
      <Toasts />
    </div>
  )
}
