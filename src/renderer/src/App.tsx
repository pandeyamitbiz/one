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
import { speak } from './voice/tts'

const NAV: { path: string; label: string; ico: string }[] = [
  { path: '/', label: 'Today', ico: '☀' },
  { path: '/plan', label: 'Plan', ico: '🗓' },
  { path: '/inbox', label: 'Inbox', ico: '📥' },
  { path: '/ask', label: 'Ask Ziko', ico: '💬' },
  { path: '/tasks', label: 'Tasks', ico: '✓' },
  { path: '/decisions', label: 'Decisions', ico: '⚖' },
  { path: '/conversations', label: 'Conversations', ico: '🗣' },
  { path: '/notes', label: 'Notes', ico: '✎' },
  { path: '/mind', label: 'Mind', ico: '💙' },
  { path: '/review', label: 'Review', ico: '📊' },
  { path: '/schedules', label: 'Schedules', ico: '⏰' },
  { path: '/scan', label: 'Scan', ico: '📷' },
  { path: '/files', label: 'Files', ico: '📎' },
  { path: '/search', label: 'Search', ico: '🔎' },
  { path: '/activity', label: 'Activity', ico: '↺' }
]

async function loadSettings(): Promise<void> {
  const s = await window.one.settings.get()
  if (store.get().settings?.voiceGender !== s.voiceGender) clearVoiceCache()
  store.set({ settings: s })
  setPreferredVoice(s.voiceName)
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
          <button key={n.path} className={`nav${path === n.path ? ' on' : ''}`} onClick={() => navigate(n.path)}>
            <span className="ico">{n.ico}</span>
            {n.label}
            {n.path === '/inbox' && inbox.length > 0 && <span className="count">{inbox.length}</span>}
          </button>
        ))}
        <button className="nav" onClick={() => setPalette(true)} title="Search or jump anywhere">
          <span className="ico">⌘</span>Quick find<span className="count" style={{ background: 'var(--panel2)', color: 'var(--muted)' }}>Ctrl+K</span>
        </button>
        <div className="spacer" />
        <button className={`nav${path === '/settings' ? ' on' : ''}`} onClick={() => navigate('/settings')}>
          <span className="ico">⚙</span>Settings
        </button>
      </nav>
      <main className="main">
        <Page path={path} query={query} />
      </main>
      {path !== '/ask' && <ZikoDock />}
      <FocusBar />
      {palette && <Palette onClose={() => setPalette(false)} onOpenItem={setOpened} />}
      {opened && <ItemEditor item={opened} onClose={() => setOpened(null)} />}
      <Toasts />
    </div>
  )
}
