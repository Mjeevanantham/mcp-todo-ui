import { useCallback, useEffect, useRef, useState, useMemo } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts'

type Task = { id: string; title: string; done: boolean; assignee?: string; updatedAt: string }
type NotificationEvent = { channel: string; payload: any; receivedAt: number }
type ToastVariant = 'info' | 'success' | 'error'
type Toast = { id: number; message: string; variant: ToastVariant }

export function TaskDashboard({ apiUrl }: { apiUrl: string }) {
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:3000/mcp/ws'
  const [tasks, setTasks] = useState<Task[]>([])
  const [connected, setConnected] = useState(false)
  const [events, setEvents] = useState<NotificationEvent[]>([])
  const wsRef = useRef<WebSocket | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [toasts, setToasts] = useState<Toast[]>([])
  const listTasksRequestIdRef = useRef<number | null>(null)
  const cardClass =
    'rounded-3xl border border-white/10 bg-slate-900/60 backdrop-blur-lg shadow-[0_18px_45px_rgba(15,23,42,0.55)]'

  const addLog = useCallback((msg: string) => {
    setLogs(l => [new Date().toISOString() + ' - ' + msg, ...l].slice(0, 200))
  }, [])

  const pushToast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = Date.now() + Math.random()
    setToasts(t => [...t, { id, message, variant }])
    setTimeout(() => {
      setToasts(t => t.filter(toast => toast.id !== id))
    }, 4000)
  }, [])

  const handleWsMessage = useCallback((obj: any) => {
    if (!obj) {
      return
    }

    if (obj.result && obj.result.hello) {
      addLog(`hello ${obj.result.hello}`)
    }

    if (obj.method === 'notification' && obj.params) {
      const { channel, payload } = obj.params
      const evt: NotificationEvent = { channel, payload, receivedAt: Date.now() }
      setEvents(e => [evt, ...e].slice(0, 500))
      addLog(`notification ${channel} ${JSON.stringify(payload).slice(0,120)}`)
      if (payload && payload.task) {
        setTasks(prev => {
          const idx = prev.findIndex(t => t.id === payload.task.id)
          if (idx === -1) return [payload.task, ...prev]
          const copy = [...prev]; copy[idx] = payload.task; return copy
        })
        if (payload.type === 'created') {
          pushToast(`Task created: ${payload.task.title}`, 'success')
        } else if (payload.type === 'updated') {
          pushToast(`Task updated: ${payload.task.title}`, 'info')
        }
      }
    }

    if (obj.id && obj.result) {
      if (listTasksRequestIdRef.current === obj.id) {
        const incoming = obj.result?.tasks ?? obj.result?.data ?? obj.result
        if (Array.isArray(incoming)) {
          setTasks(incoming)
          addLog('loaded tasks via listTasks')
          setLoading(false)
        } else {
          addLog('listTasks result unexpected shape')
          setLoading(false)
          pushToast('Unable to load tasks (unexpected response)', 'error')
        }
        listTasksRequestIdRef.current = null
        return
      }
      addLog('rpc result id=' + obj.id)
    }
    if (obj.id && obj.error) {
      if (listTasksRequestIdRef.current === obj.id) {
        setLoading(false)
        listTasksRequestIdRef.current = null
      }
      pushToast(obj.error?.message ?? 'RPC error', 'error')
      addLog('rpc error id=' + obj.id)
    }
  }, [addLog])

  const requestLatestTasks = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) { addLog('ws not open'); return }
    const id = Date.now()
    listTasksRequestIdRef.current = id
    setLoading(true)
    const req = { jsonrpc: '2.0', id, method: 'callTool', params: { tool: 'listTasks', args: {} } }
    wsRef.current.send(JSON.stringify(req))
    addLog('sent listTasks')
  }, [addLog, pushToast])

  const subscribe = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      addLog('ws not open')
      pushToast('WebSocket not connected yet', 'error')
      return
    }
    const req = { jsonrpc: '2.0', id: Date.now(), method: 'subscribe', params: { channel: 'tasks' } }
    wsRef.current.send(JSON.stringify(req))
    addLog('sent subscribe')
    requestLatestTasks()
    pushToast('Subscribed to task stream', 'info')
  }, [addLog, requestLatestTasks, pushToast])

  useEffect(() => {
    const tokenPromise = fetch(`${apiUrl}/token`)
      .then(r => r.json())
      .then(j => j.token)
      .catch(() => {
        pushToast('Failed to fetch auth token', 'error')
        return null
      })
    let ws: WebSocket | null = null

    tokenPromise.then((token) => {
      const url = new URL(wsUrl)
      if (token) url.searchParams.set('token', token)
      try {
        ws = new WebSocket(url.toString())
      } catch (e) {
        addLog('ws create error ' + String(e))
        pushToast('Unable to open WebSocket connection', 'error')
        return
      }
      wsRef.current = ws

      ws.addEventListener('open', () => {
        setConnected(true)
        addLog('ws open')
        pushToast('Connected to MCP stream', 'success')
        subscribe()
      })
      ws.addEventListener('close', () => {
        setConnected(false)
        addLog('ws close')
        setLoading(false)
        pushToast('WebSocket disconnected', 'error')
      })
      ws.addEventListener('message', (ev) => {
        try {
          const obj = JSON.parse(ev.data.toString())
          handleWsMessage(obj)
        } catch (e) {
          addLog('ws parse error')
          pushToast('Failed to parse WebSocket message', 'error')
        }
      })

      return
    })

    return () => {
      try { ws?.close() } catch {}
    }
  }, [wsUrl, apiUrl, handleWsMessage, addLog, subscribe, requestLatestTasks, pushToast])

  async function callSuggest(title: string) {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) { addLog('ws not open'); return }
    const id = Date.now()
    const req = { jsonrpc: '2.0', id, method: 'callTool', params: { tool: 'suggestAssignee', args: { title } } }
    wsRef.current.send(JSON.stringify(req))
    addLog('sent suggestAssignee')

    const onMsg = (ev: MessageEvent) => {
      try {
        const o = JSON.parse(ev.data.toString())
        if (o.id === id && o.result) {
          setSuggestion(o.result.suggested)
          addLog('suggestion: ' + o.result.suggested)
          pushToast(`Try assigning to ${o.result.suggested}`, 'info')
          wsRef.current?.removeEventListener('message', onMsg as any)
        }
      } catch {
        pushToast('Failed to parse suggestion', 'error')
      }
    }
    wsRef.current.addEventListener('message', onMsg as any)
  }

  async function createTask(title: string, assignee?: string) {
    try {
      const resp = await fetch(`${apiUrl}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, assignee }) })
      const t = await resp.json()
      addLog('created task ' + t.id)
      setTasks(prev => [t, ...prev])
      pushToast(`Created "${t.title}"`, 'success')
    } catch (e) {
      addLog('create task error')
      pushToast('Failed to create task', 'error')
    }
  }

  const analytics = useMemo(() => {
    const total = tasks.length
    const created = events.filter(e => e.payload?.type === 'created').length
    const updated = events.filter(e => e.payload?.type === 'updated').length
    const now = Date.now()
    const buckets: { t: string; v: number }[] = []
    for (let i = 9; i >= 0; i--) {
      const start = now - i * 60_000
      const count = events.filter(ev => ev.receivedAt >= start && ev.receivedAt < start + 60_000).length
      buckets.push({ t: new Date(start).toLocaleTimeString(), v: count })
    }
    return { total, created, updated, buckets }
  }, [tasks, events])

  const statusText = connected ? (loading ? 'Streaming...' : 'Connected') : loading ? 'Connecting...' : 'Listening idle'
  const statusShell =
    connected
      ? 'border border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
      : loading
        ? 'border border-amber-400/30 bg-amber-500/10 text-amber-200'
        : 'border border-white/10 bg-slate-800/70 text-slate-300'
  const statusDotClass = connected ? 'animate-pulse bg-emerald-400' : loading ? 'animate-pulse bg-amber-300' : 'bg-slate-500'
  const subscribeLabel = connected ? (loading ? 'Refreshing...' : 'Refresh stream') : 'Connect & Subscribe'
  const toastStyles: Record<ToastVariant, string> = {
    info: 'border border-sky-400/30 bg-slate-900/85 text-sky-200',
    success: 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    error: 'border border-rose-400/40 bg-rose-500/15 text-rose-100',
  }
  const showSkeleton = loading && tasks.length === 0

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <section className={`${cardClass} xl:col-span-8 p-6 lg:p-8`}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-slate-50">Live tasks</h2>
              <p className="text-sm text-slate-400">Track assignments streaming in from the MCP pipeline.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold tracking-wide ${statusShell}`}
              >
                <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
                {statusText}
              </span>
              <button
                className="inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-300 focus:ring-offset-2 focus:ring-offset-slate-900"
                onClick={subscribe}
              >
                {subscribeLabel}
              </button>
              <button
                className="inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/20 px-4 py-2 text-sm font-semibold text-sky-200 transition hover:bg-sky-500/30 focus:outline-none focus:ring-2 focus:ring-sky-400 focus:ring-offset-2 focus:ring-offset-slate-900"
                onClick={() => callSuggest('Fix login bug')}
              >
                Suggest Assignee
              </button>
            </div>
          </div>

          <div className="max-h-[60vh] space-y-3 overflow-auto pr-1">
            {showSkeleton && <TaskSkeletonList />}
            {!showSkeleton &&
              tasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-white/10 bg-slate-900/75 p-4 shadow-inner shadow-black/40 transition hover:-translate-y-0.5 hover:border-emerald-400/30 hover:bg-slate-900/65"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-base font-semibold text-slate-50">{t.title}</p>
                      <p className="text-xs uppercase tracking-wider text-slate-400">{t.assignee || 'Unassigned'}</p>
                      <p className="mt-1 text-xs text-slate-500">Updated {new Date(t.updatedAt).toLocaleString()}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          t.done
                            ? 'border border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                            : 'border border-amber-400/30 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {t.done ? 'Completed' : 'In progress'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            {!showSkeleton && tasks.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 bg-slate-900/70 p-10 text-center text-slate-400">
                <span className="text-3xl">🌌</span>
                <p className="text-sm">No tasks yet. Create one to watch the realtime stream light up.</p>
              </div>
            )}
          </div>

          <CreateTaskForm onCreate={createTask} suggestion={suggestion} />
        </div>
      </section>

      <aside className="space-y-6 xl:col-span-4">
        <section className={`${cardClass} p-6`}>
          <h3 className="text-lg font-semibold text-slate-50">Analytics</h3>
          <p className="mt-1 text-sm text-slate-400">Realtime activity over the last 10 minutes.</p>
          <div className="mt-5 grid grid-cols-3 gap-4 text-center sm:text-left">
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400">Total tasks</p>
              <p className="mt-1 text-2xl font-semibold text-slate-50">{analytics.total}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400">Created</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-300">{analytics.created}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400">Updated</p>
              <p className="mt-1 text-2xl font-semibold text-sky-300">{analytics.updated}</p>
            </div>
          </div>

          <div className="mt-6 h-48 rounded-2xl border border-white/10 bg-slate-950/60 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.buckets}>
                <CartesianGrid stroke="rgba(148,163,184,0.2)" strokeDasharray="4 6" />
                <XAxis dataKey="t" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} stroke="#94a3b8" tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderRadius: '0.75rem',
                    border: '1px solid rgba(148,163,184,0.35)',
                    color: '#e2e8f0',
                  }}
                />
                <Line type="monotone" dataKey="v" stroke="#38bdf8" strokeWidth={2.4} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className={`${cardClass} p-6`}>
          <h3 className="text-lg font-semibold text-slate-50">Event timeline</h3>
          <p className="mt-1 text-sm text-slate-400">Incoming websocket notifications in chronological order.</p>
          <ul className="mt-4 flex max-h-72 flex-col gap-3 overflow-y-auto pr-2">
            {events.map((e, i) => (
              <li key={i} className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-500">
                  <span>{new Date(e.receivedAt).toLocaleTimeString()}</span>
                  <span>{e.channel}</span>
                </div>
                <div className="mt-2 text-sm text-slate-200">
                  {e.payload?.type} • {e.payload?.task?.title ?? JSON.stringify(e.payload).slice(0, 60)}
                </div>
              </li>
            ))}
            {events.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/10 bg-slate-900/70 p-6 text-center text-slate-400">
                No events yet.
              </div>
            )}
          </ul>
        </section>

        <section className={`${cardClass} p-6`}>
          <h3 className="text-lg font-semibold text-slate-50">Logs</h3>
          <p className="mt-1 text-sm text-slate-400">Transport and RPC traces, newest first.</p>
          <div className="mt-4 max-h-48 overflow-auto rounded-2xl border border-white/5 bg-slate-950/60 p-4 text-xs text-slate-300">
            {logs.map((l, i) => (
              <div key={i} className="border-b border-white/5 pb-2 last:border-0 last:pb-0">
                {l}
              </div>
            ))}
            {logs.length === 0 && <div className="text-slate-500">No logs yet.</div>}
          </div>
        </section>
      </aside>

      <div className="pointer-events-none fixed bottom-6 right-6 z-[60] flex w-full max-w-xs flex-col gap-3">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-2xl px-4 py-3 text-sm shadow-lg shadow-black/40 backdrop-blur ${toastStyles[toast.variant]}`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  )
}

function CreateTaskForm({ onCreate, suggestion }: { onCreate: (t: string, a?: string) => void; suggestion?: string | null }) {
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState('')
  useEffect(() => { if (suggestion) setAssignee(suggestion) }, [suggestion])
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-5 shadow-inner shadow-black/40">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
        <div className="flex-1">
          <label className="text-xs uppercase tracking-widest text-slate-400">Task title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900/60 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40"
            placeholder="e.g. Ship websocket monitoring"
          />
        </div>
        <div className="w-full lg:w-56">
          <label className="text-xs uppercase tracking-widest text-slate-400">Assignee</label>
          <input
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900/60 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            placeholder="Who's on it?"
          />
          {suggestion && (
            <p className="mt-1 text-xs text-emerald-300">Suggested by MCP: <span className="font-semibold">{suggestion}</span></p>
          )}
        </div>
        <div className="flex w-full gap-3 lg:w-auto">
          <button
            className={`w-full rounded-xl px-5 py-3 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-300 focus:ring-offset-2 focus:ring-offset-slate-900 lg:w-auto ${
              title.trim()
                ? 'border border-emerald-400/40 bg-emerald-500 text-slate-900 hover:bg-emerald-400'
                : 'cursor-not-allowed border border-white/10 bg-slate-800/60 text-slate-500'
            }`}
            disabled={!title.trim()}
            onClick={() => {
              const trimmedTitle = title.trim()
              if (trimmedTitle) {
                onCreate(trimmedTitle, assignee.trim() || undefined)
                setTitle('')
                setAssignee('')
              }
            }}
          >
            Create task
          </button>
          <button
            className="w-full rounded-xl border border-white/10 bg-transparent px-5 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2 focus:ring-offset-slate-900 lg:w-auto"
            onClick={() => {
              setTitle('')
              setAssignee('')
            }}
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  )
}

function TaskSkeletonList() {
  return (
    <>
      {[0, 1, 2].map((key) => (
        <div
          key={key}
          className="animate-pulse rounded-2xl border border-white/5 bg-slate-900/50 p-4 shadow-inner shadow-black/30"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="h-4 w-48 rounded bg-slate-700/60" />
              <div className="h-3 w-32 rounded bg-slate-800/60" />
              <div className="h-3 w-40 rounded bg-slate-800/40" />
            </div>
            <div className="h-6 w-24 rounded-full border border-white/10 bg-slate-800/50" />
          </div>
        </div>
      ))}
    </>
  )
}
