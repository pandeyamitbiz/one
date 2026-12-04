import { type ReactElement } from 'react'
import type { ActivityEntry, Attachment, Item } from '@shared/types'
import { useData } from '../lib/hooks'
import { guard } from '../lib/store'
import { timeAgo } from '../lib/format'

export function Activity(): ReactElement {
  const [log] = useData(() => window.one.activity.list(), [], [] as ActivityEntry[])
  const [trash] = useData(() => window.one.items.list({ onlyDeleted: true }), [], [] as Item[])
  return (
    <div className="page">
      <h1>Activity and trash</h1>
      <p className="sub">Every change you or Ziko make is logged here. Undo anything, including file moves and deletes.</p>
      <div className="grid2">
        <div className="card">
          <h3>Activity</h3>
          {!log.length && <div className="empty">No changes yet.</div>}
          {log.map((a) => (
            <div key={a.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="grow">{a.summary}</span>
              <span className="muted">{timeAgo(a.at)}</span>
              {['create', 'update', 'delete', 'trash', 'move'].includes(a.action) && (
                <button className="btn ghost" onClick={() => void guard(window.one.activity.undo(a.id), 'Undone')}>
                  Undo
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="card">
          <h3>Trash (kept 30 days)</h3>
          {!trash.length && <div className="empty">Trash is empty.</div>}
          {trash.map((i) => (
            <div key={i.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="grow">{i.title}</span>
              <span className="muted">{i.deletedAt && timeAgo(i.deletedAt)}</span>
              <button className="btn ghost" onClick={() => void guard(window.one.items.restore(i.id), 'Restored')}>
                Restore
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Files(): ReactElement {
  const [files] = useData(() => window.one.attachments.list(), [], [] as Attachment[])
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Files</h1>
        <button className="btn primary" onClick={() => void guard(window.one.attachments.pick(null), 'Uploaded')}>
          + Upload
        </button>
      </div>
      <p className="sub">Files you uploaded, attached or scanned. Ziko can read all of them. Ziko can also work with files anywhere in the folders you allowed in Settings.</p>
      <div
        className="card"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const paths = Array.from(e.dataTransfer.files).map((f) => window.one.filePath(f))
          void guard(window.one.attachments.add(paths, null), 'Uploaded')
        }}
      >
        {!files.length && <div className="empty">Drop files here.</div>}
        <table className="t">
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>📎 {f.name}</td>
                <td className="muted">{(f.size / 1024).toFixed(0)} KB</td>
                <td className="muted">{timeAgo(f.createdAt)}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn ghost" onClick={() => void window.one.attachments.open(f.path)}>
                    Open
                  </button>
                  <button className="btn ghost danger" onClick={() => void guard(window.one.attachments.remove(f.id))}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
