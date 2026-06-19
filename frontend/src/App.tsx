import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ExternalLink,
  Folder,
  FolderTree,
  LoaderCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Rocket,
  ShieldEllipsis,
  TerminalSquare,
  Trash2,
} from 'lucide-react'

type FileEntry = {
  name: string
  path: string
  type: 'file' | 'dir' | 'unknown'
  size: number
  permissions: string
  modifiedTime: string
}

type SessionState = {
  apiKey: string
  sandboxId: string
  template: string
  sandboxState: string
  timeoutSeconds: number
  homePath: string
  currentPath: string
  opencodePort: number
  opencodeUrl: string
  opencodePid: number | null
  urlReady: boolean
  files: FileEntry[]
  message: string
}

type LaunchResponse = Omit<SessionState, 'apiKey' | 'currentPath'>

type StatusResponse = {
  sandboxId: string
  template: string
  sandboxState: string
  timeoutSeconds: number
  homePath: string
  opencodePort: number
  opencodeUrl: string | null
  urlReady: boolean
}

type DirectoryResponse = {
  path: string
  files: FileEntry[]
}

type ActionState = 'idle' | 'launching' | 'pausing' | 'resuming' | 'refreshing' | 'files'

type Banner = {
  kind: 'info' | 'error'
  text: string
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ??
  'https://8000-ia0pik29zwcj9c4jgb68r.e2b.app'
const STORAGE_KEY = 'opencode-e2b-runner-session'
const DEFAULT_TEMPLATE = 'opencode'

function App() {
  const [apiKey, setApiKey] = useState('')
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE)
  const [session, setSession] = useState<SessionState | null>(null)
  const [action, setAction] = useState<ActionState>('idle')
  const [banner, setBanner] = useState<Banner | null>(null)

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (!stored) {
      return
    }

    try {
      const parsed = JSON.parse(stored) as SessionState
      setSession(parsed)
      setApiKey(parsed.apiKey)
      setTemplate(parsed.template)
      setBanner({ kind: 'info', text: 'Recovered your last sandbox session from localStorage.' })
    } catch {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  }, [])

  useEffect(() => {
    if (!session) {
      window.localStorage.removeItem(STORAGE_KEY)
      return
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  }, [session])

  const busy = action !== 'idle'
  const currentFiles = session?.files ?? []
  const crumbs = useMemo(() => buildBreadcrumbs(session?.currentPath ?? session?.homePath ?? '/home/user'), [session])

  async function handleLaunch() {
    if (!apiKey.trim()) {
      setBanner({ kind: 'error', text: 'Enter your E2B API key to launch a sandbox.' })
      return
    }

    setAction('launching')
    setBanner({ kind: 'info', text: 'Creating the sandbox, installing OpenCode, and waiting for the web UI on port 4096.' })

    try {
      const response = await apiRequest<LaunchResponse>('/api/sandboxes/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: apiKey.trim(),
          template: template.trim() || DEFAULT_TEMPLATE,
        }),
      })

      const nextSession: SessionState = {
        ...response,
        apiKey: apiKey.trim(),
        currentPath: response.homePath,
      }

      setSession(nextSession)
      setBanner({ kind: 'info', text: response.message })
    } catch (error) {
      setBanner({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setAction('idle')
    }
  }

  async function handlePause() {
    if (!session) {
      return
    }

    setAction('pausing')
    setBanner({ kind: 'info', text: 'Pausing the sandbox and preserving its state.' })

    try {
      const response = await apiRequest<{ sandboxState: string; message: string }>('/api/sandboxes/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: session.apiKey, sandboxId: session.sandboxId }),
      })

      setSession((current) =>
        current
          ? {
              ...current,
              sandboxState: response.sandboxState,
              message: response.message,
            }
          : current,
      )
      setBanner({ kind: 'info', text: response.message })
    } catch (error) {
      setBanner({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setAction('idle')
    }
  }

  async function handleResume() {
    if (!session) {
      return
    }

    setAction('resuming')
    setBanner({ kind: 'info', text: 'Resuming the sandbox and checking that OpenCode is reachable again.' })

    try {
      const response = await apiRequest<LaunchResponse>('/api/sandboxes/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: session.apiKey,
          sandboxId: session.sandboxId,
          template: session.template,
          opencodeUrl: session.opencodeUrl,
          opencodePid: session.opencodePid,
        }),
      })

      setSession((current) =>
        current
          ? {
              ...current,
              ...response,
              currentPath: current.currentPath || response.homePath,
            }
          : null,
      )
      setBanner({ kind: 'info', text: response.message })
    } catch (error) {
      setBanner({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setAction('idle')
    }
  }

  async function handleRefresh() {
    if (!session) {
      return
    }

    setAction('refreshing')
    setBanner({ kind: 'info', text: 'Refreshing sandbox status and the current directory.' })

    try {
      const status = await apiRequest<StatusResponse>(
        `/api/sandboxes/${encodeURIComponent(session.sandboxId)}?${new URLSearchParams({
          apiKey: session.apiKey,
          template: session.template,
          opencodeUrl: session.opencodeUrl,
        }).toString()}`,
      )

      const files = await apiRequest<DirectoryResponse>(
        `/api/sandboxes/${encodeURIComponent(session.sandboxId)}/files?${new URLSearchParams({
          apiKey: session.apiKey,
          path: session.currentPath,
        }).toString()}`,
      )

      setSession((current) =>
        current
          ? {
              ...current,
              ...status,
              opencodeUrl: status.opencodeUrl ?? current.opencodeUrl,
              currentPath: files.path,
              files: files.files,
            }
          : current,
      )
      setBanner({ kind: 'info', text: 'Sandbox status refreshed.' })
    } catch (error) {
      setBanner({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setAction('idle')
    }
  }

  async function openPath(path: string) {
    if (!session) {
      return
    }

    setAction('files')
    try {
      const response = await apiRequest<DirectoryResponse>(
        `/api/sandboxes/${encodeURIComponent(session.sandboxId)}/files?${new URLSearchParams({
          apiKey: session.apiKey,
          path,
        }).toString()}`,
      )

      setSession((current) =>
        current
          ? {
              ...current,
              currentPath: response.path,
              files: response.files,
            }
          : current,
      )
      setBanner({ kind: 'info', text: `Showing ${response.path}` })
    } catch (error) {
      setBanner({ kind: 'error', text: getErrorMessage(error) })
    } finally {
      setAction('idle')
    }
  }

  function handleClearSession() {
    setSession(null)
    setApiKey('')
    setTemplate(DEFAULT_TEMPLATE)
    setBanner({ kind: 'info', text: 'Cleared the saved local session.' })
  }

  function openOpencode() {
    if (!session?.opencodeUrl) {
      return
    }

    window.open(session.opencodeUrl, '_blank', 'noopener,noreferrer')
  }

  return (
    <main className="shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      {!session ? (
        <section className="launch-layout">
          <div className="story-card panel">
            <p className="eyebrow">OpenCode in a browser, backed by E2B</p>
            <h1>Launch a disposable coding cockpit without touching your local machine.</h1>
            <p className="lede">
              This app creates an E2B sandbox, optionally uses your custom template, installs OpenCode,
              runs <code>opencode web</code> on port 4096, and hands you a browser-ready link.
            </p>

            <div className="feature-grid">
              <InfoTile
                icon={<Rocket size={20} />}
                title="1-hour runtime"
                text="Every sandbox is launched with a 3600-second timeout and pause-ready lifecycle."
              />
              <InfoTile
                icon={<FolderTree size={20} />}
                title="/home/user explorer"
                text="Browse the sandbox home directory directly from the dashboard after launch."
              />
              <InfoTile
                icon={<ShieldEllipsis size={20} />}
                title="Local-only session memory"
                text="No database is used. The active session is stored only in your browser localStorage."
              />
            </div>
          </div>

          <div className="form-card panel">
            <div className="panel-heading">
              <p className="eyebrow">Sandbox launch</p>
              <h2>Connect E2B and boot OpenCode</h2>
            </div>

            {banner ? <BannerView banner={banner} /> : null}

            <label className="field">
              <span>E2B API key</span>
              <input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="e2b_..."
                autoComplete="off"
                spellCheck={false}
              />
            </label>

            <label className="field">
              <span>Custom E2B template</span>
              <input
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
                placeholder={DEFAULT_TEMPLATE}
                autoComplete="off"
                spellCheck={false}
              />
              <small>Leave as {DEFAULT_TEMPLATE} or replace it with your own sandbox template id.</small>
            </label>

            <button className="primary-button" onClick={handleLaunch} disabled={busy}>
              {action === 'launching' ? <LoaderCircle className="spin" size={18} /> : <TerminalSquare size={18} />}
              <span>{action === 'launching' ? 'Launching sandbox...' : 'Launch OpenCode workspace'}</span>
            </button>

            <div className="form-meta">
              <span>Frontend → {API_BASE}</span>
              <span>Command → npm i -g opencode-ai && opencode web --port 4096</span>
            </div>
          </div>
        </section>
      ) : (
        <section className="workspace-layout">
          <header className="workspace-header panel">
            <div>
              <p className="eyebrow">Active sandbox session</p>
              <h2>OpenCode launch page</h2>
              <p className="lede compact">
                Control the sandbox lifecycle, open OpenCode in a new browser tab, and inspect files under
                <code> /home/user</code>.
              </p>
            </div>

            <div className="action-cluster">
              <ActionButton onClick={openOpencode} disabled={!session.opencodeUrl} accent>
                <ExternalLink size={17} />
                <span>Open OpenCode in new tab</span>
              </ActionButton>
              <ActionButton onClick={handleRefresh} disabled={busy}>
                {action === 'refreshing' ? <LoaderCircle className="spin" size={17} /> : <RefreshCw size={17} />}
                <span>Refresh</span>
              </ActionButton>
              <ActionButton onClick={handlePause} disabled={busy || session.sandboxState === 'paused'}>
                {action === 'pausing' ? <LoaderCircle className="spin" size={17} /> : <PauseCircle size={17} />}
                <span>Pause</span>
              </ActionButton>
              <ActionButton onClick={handleResume} disabled={busy || session.sandboxState !== 'paused'}>
                {action === 'resuming' ? <LoaderCircle className="spin" size={17} /> : <PlayCircle size={17} />}
                <span>Resume</span>
              </ActionButton>
              <ActionButton onClick={handleClearSession} disabled={busy} danger>
                <Trash2 size={17} />
                <span>Clear local session</span>
              </ActionButton>
            </div>
          </header>

          {banner ? <BannerView banner={banner} /> : null}

          <div className="metric-grid">
            <MetricCard label="Sandbox" value={session.sandboxId} emphasis="mono" />
            <MetricCard label="Template" value={session.template} />
            <MetricCard label="State" value={session.sandboxState} chip={session.sandboxState} />
            <MetricCard label="OpenCode URL" value={session.urlReady ? 'Ready' : 'Warming up'} chip={session.urlReady ? 'ready' : 'pending'} />
            <MetricCard label="Timeout" value={`${session.timeoutSeconds / 60} min`} />
            <MetricCard label="Port" value={String(session.opencodePort)} emphasis="mono" />
          </div>

          <div className="workspace-grid">
            <section className="panel status-panel">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Connection details</p>
                  <h3>Launch summary</h3>
                </div>
              </div>

              <dl className="detail-list">
                <DetailRow label="OpenCode URL" value={session.opencodeUrl} mono />
                <DetailRow label="Home path" value={session.homePath} mono />
                <DetailRow label="Current path" value={session.currentPath} mono />
                <DetailRow label="Command PID" value={session.opencodePid ? String(session.opencodePid) : 'unknown'} mono />
                <DetailRow label="Persistence" value="localStorage only" />
              </dl>
            </section>

            <section className="panel explorer-panel">
              <div className="section-heading between">
                <div>
                  <p className="eyebrow">Sandbox files</p>
                  <h3>Explorer</h3>
                </div>
                <div className="action-cluster slim">
                  <ActionButton onClick={() => openPath(parentPath(session.currentPath, session.homePath))} disabled={busy || session.currentPath === session.homePath}>
                    <Folder size={16} />
                    <span>Up</span>
                  </ActionButton>
                  <ActionButton onClick={() => openPath(session.currentPath)} disabled={busy}>
                    {action === 'files' ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
                    <span>Refresh files</span>
                  </ActionButton>
                </div>
              </div>

              <nav className="breadcrumbs" aria-label="File explorer breadcrumbs">
                {crumbs.map((crumb) => (
                  <button
                    key={crumb.path}
                    type="button"
                    onClick={() => openPath(crumb.path)}
                    disabled={busy}
                    className={crumb.path === session.currentPath ? 'crumb active' : 'crumb'}
                  >
                    {crumb.label}
                  </button>
                ))}
              </nav>

              <div className="file-list">
                {currentFiles.length === 0 ? (
                  <div className="empty-state">This directory is empty.</div>
                ) : (
                  currentFiles.map((entry) => {
                    const isDir = entry.type === 'dir'
                    return (
                      <button
                        type="button"
                        key={entry.path}
                        className={isDir ? 'file-row clickable' : 'file-row'}
                        onClick={() => {
                          if (isDir) {
                            void openPath(entry.path)
                          }
                        }}
                        disabled={busy || !isDir}
                      >
                        <div className="file-main">
                          <span className={isDir ? 'file-icon folder' : 'file-icon'}>{isDir ? '▣' : '—'}</span>
                          <div>
                            <strong>{entry.name}</strong>
                            <p>{entry.path}</p>
                          </div>
                        </div>
                        <div className="file-meta">
                          <span>{entry.permissions || entry.type}</span>
                          <span>{formatBytes(entry.size)}</span>
                          <span>{formatDate(entry.modifiedTime)}</span>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </section>
          </div>
        </section>
      )}
    </main>
  )
}

function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return fetch(`${API_BASE}${path}`, init).then(async (response) => {
    let payload: unknown = null

    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!response.ok) {
      const detail = getDetailMessage(payload)
      throw new Error(detail || `Request failed with status ${response.status}`)
    }

    return payload as T
  })
}

function getDetailMessage(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
    const detail = payload as { detail?: unknown }
    return typeof detail.detail === 'string' ? detail.detail : 'Request failed.'
  }

  return ''
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return 'Something went wrong.'
}

function buildBreadcrumbs(currentPath: string): Array<{ label: string; path: string }> {
  const clean = currentPath === '/' ? '/' : currentPath.replace(/\/$/, '')
  const parts = clean.split('/').filter(Boolean)
  const crumbs: Array<{ label: string; path: string }> = [{ label: '/', path: '/' }]
  let aggregate = ''

  for (const part of parts) {
    aggregate += `/${part}`
    crumbs.push({ label: part, path: aggregate })
  }

  return crumbs.filter((crumb) => crumb.path === '/' || crumb.path.startsWith('/home'))
}

function parentPath(currentPath: string, homePath: string): string {
  if (currentPath === homePath) {
    return homePath
  }

  const pieces = currentPath.replace(/\/$/, '').split('/').filter(Boolean)
  pieces.pop()
  const nextPath = `/${pieces.join('/')}`
  return nextPath.startsWith(homePath) ? nextPath : homePath
}

function formatBytes(value: number): string {
  if (!value) {
    return '0 B'
  }

  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let index = 0

  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }

  return `${size.toFixed(size >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

function formatDate(value: string): string {
  if (!value) {
    return '—'
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleString()
}

function BannerView({ banner }: { banner: Banner }) {
  return (
    <div className={banner.kind === 'error' ? 'banner error' : 'banner'}>
      <AlertTriangle size={18} />
      <span>{banner.text}</span>
    </div>
  )
}

function InfoTile({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <article className="info-tile">
      <div className="info-icon">{icon}</div>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </article>
  )
}

function MetricCard({
  label,
  value,
  chip,
  emphasis,
}: {
  label: string
  value: string
  chip?: string
  emphasis?: 'mono'
}) {
  return (
    <article className="metric-card panel">
      <span>{label}</span>
      <strong className={emphasis === 'mono' ? 'mono' : ''}>{value}</strong>
      {chip ? <em className="chip">{chip}</em> : null}
    </article>
  )
}

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="detail-row">
      <dt>{label}</dt>
      <dd className={mono ? 'mono' : ''}>{value}</dd>
    </div>
  )
}

function ActionButton({
  children,
  onClick,
  disabled,
  accent = false,
  danger = false,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  accent?: boolean
  danger?: boolean
}) {
  const className = ['secondary-button']
  if (accent) {
    className.push('accent')
  }
  if (danger) {
    className.push('danger')
  }

  return (
    <button className={className.join(' ')} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

export default App