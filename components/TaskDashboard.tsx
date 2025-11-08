import React, { useEffect, useRef, useState, useMemo } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts'

type Task = { id: string; title: string; done: boolean; assignee?: string; updatedAt: string }
type NotificationEvent = { channel: string; payload: any; receivedAt: number }

export function TaskDashboard({ initialTasks, apiUrl }: { initialTasks: Task[]; apiUrl: string }) {
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:3000/mcp/ws'
  const [tasks, setTasks] = useState<Task[]>(initialTasks || [])
  const [connected, setConnected] = useState(false)
  const [events, setEvents] = useState<NotificationEvent[]>([])
  const wsRef = useRef<WebSocket | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const [suggestion, setSuggestion] = useState<string | null>(null)

  useEffect(() => {
    if (initialTasks && initialTasks.length === 0) {
      fetch(`${apiUrl}/tasks`).then(r => r.json()).then(setTasks).catch(()=>{})
    }
  }, [initialTasks, apiUrl])

  useEffect(() => {
    const tokenPromise = fetch(`${apiUrl}/token`).then(r => r.json()).then(j => j.token).catch(()=>null)
    let ws: WebSocket | null = null

    tokenPromise.then((token) => {
      const url = new URL(wsUrl)
      if (token) url.searchParams.set('token', token)
      try {
        ws = new WebSocket(url.toString())
      } catch (e) {
        addLog('ws create error ' + String(e))
        return
      }
      wsRef.current = ws

      ws.addEventListener('open', () => { setConnected(true); addLog('ws open'); })
      ws.addEventListener('close', () => { setConnected(false); addLog('ws close'); })
      ws.addEventListener('message', (ev) => {
        try {
          const obj = JSON.parse(ev.data.toString())
          handleWsMessage(obj)
        } catch (e) {
          addLog('ws parse error')
        }
      })

      return
    })

    return () => {
      try { ws?.close() } catch {}
    }
  }, [wsUrl, apiUrl])

  function addLog(msg: string) {
    setLogs(l => [new Date().toISOString() + ' - ' + msg, ...l].slice(0, 200))
  }

  function handleWsMessage(obj: any) {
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
      }
    }

    if (obj.id && obj.result) {
      addLog('rpc result id=' + obj.id)
    }
  }

  async function subscribe() {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) { addLog('ws not open'); return }
    const req = { jsonrpc: '2.0', id: Date.now(), method: 'subscribe', params: { channel: 'tasks' } }
    wsRef.current.send(JSON.stringify(req))
    addLog('sent subscribe')
  }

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
          wsRef.current?.removeEventListener('message', onMsg as any)
        }
      } catch {}
    }
    wsRef.current.addEventListener('message', onMsg as any)
  }

  async function createTask(title: string, assignee?: string) {
    try {
      const resp = await fetch(`${apiUrl}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, assignee }) })
      const t = await resp.json()
      addLog('created task ' + t.id)
      setTasks(prev => [t, ...prev])
    } catch (e) { addLog('create task error') }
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

  return (
    <div className="grid grid-cols-12 gap-6">
      <div className="col-span-8 bg-white p-4 rounded shadow">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-medium">Tasks (live)</h2>
          <div className="flex items-center gap-2">
            <button className={`px-3 py-1 rounded ${connected? 'bg-green-100':'bg-gray-100'}`} onClick={subscribe}>{connected? 'Connected':'Connect & Subscribe'}</button>
            <button className="px-3 py-1 bg-blue-600 text-white rounded" onClick={() => callSuggest('Fix login bug')}>Suggest Assignee</button>
          </div>
        </div>

        <div className="space-y-2 max-h-[60vh] overflow-auto">
          {tasks.map(t => (
            <div key={t.id} className="p-3 border rounded flex justify-between items-center">
              <div>
                <div className="font-semibold">{t.title}</div>
                <div className="text-sm text-gray-500">{t.assignee || 'unassigned'} • {new Date(t.updatedAt).toLocaleString()}</div>
              </div>
              <div className="text-sm">{t.done? '✅':'⏳'}</div>
            </div>
          ))}
          {tasks.length===0 && <div className="text-gray-500">No tasks yet.</div>}
        </div>

        <div className="mt-4">
          <CreateTaskForm onCreate={createTask} suggestion={suggestion} />
        </div>
      </div>

      <div className="col-span-4 space-y-6">
        <div className="bg-white p-4 rounded shadow">
          <h3 className="font-medium mb-2">Analytics</h3>
          <div className="text-sm text-gray-600">Total tasks: <span className="font-semibold">{analytics.total}</span></div>
          <div className="text-sm text-gray-600">Created events: <span className="font-semibold">{analytics.created}</span></div>
          <div className="text-sm text-gray-600">Updated events: <span className="font-semibold">{analytics.updated}</span></div>

          <div className="mt-4 h-40">
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={analytics.buckets}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="t" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Line type="monotone" dataKey="v" stroke="#8884d8" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-4 rounded shadow max-h-[60vh] overflow-auto">
          <h3 className="font-medium mb-2">Event timeline</h3>
          <ul className="space-y-2">
            {events.map((e, i) => (
              <li key={i} className="text-sm text-gray-700">
                <div className="text-xs text-gray-400">{new Date(e.receivedAt).toLocaleTimeString()}</div>
                <div>{e.channel} • {e.payload?.type} • {e.payload?.task?.title ?? JSON.stringify(e.payload).slice(0,60)}</div>
              </li>
            ))}
            {events.length===0 && <div className="text-gray-400">No events yet</div>}
          </ul>
        </div>

        <div className="bg-white p-4 rounded shadow">
          <h3 className="font-medium mb-2">Logs</h3>
          <div className="text-xs text-gray-600 max-h-40 overflow-auto">
            {logs.map((l, i) => <div key={i} className="mb-1">{l}</div>)}
            {logs.length===0 && <div className="text-gray-400">No logs yet</div>}
          </div>
        </div>
      </div>
    </div>
  )
}

function CreateTaskForm({ onCreate, suggestion }: { onCreate: (t: string, a?: string) => void; suggestion?: string | null }) {
  const [title, setTitle] = React.useState('')
  const [assignee, setAssignee] = React.useState('')
  useEffect(() => { if (suggestion) setAssignee(suggestion) }, [suggestion])
  return (
    <div className="border-t pt-3">
      <div className="flex gap-2 mb-2">
        <input value={title} onChange={e=>setTitle(e.target.value)} className="flex-1 border p-2 rounded" placeholder="Task title" />
        <input value={assignee} onChange={e=>setAssignee(e.target.value)} className="w-40 border p-2 rounded" placeholder="Assignee" />
      </div>
      <div className="flex gap-2">
        <button className="px-3 py-1 bg-green-600 text-white rounded" onClick={()=>{ if(title) { onCreate(title, assignee||undefined); setTitle('') } }}>Create</button>
        <button className="px-3 py-1 bg-gray-200 rounded" onClick={()=>{ setTitle(''); setAssignee('') }}>Reset</button>
      </div>
    </div>
  )
}
