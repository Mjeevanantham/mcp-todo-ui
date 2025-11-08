import useSWR from 'swr'
import { TaskDashboard } from '../components/TaskDashboard'

const fetcher = (url: string) => fetch(url).then(r => r.json())

export default function Home() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000'
  const { data: tasks } = useSWR(`${apiUrl}/tasks`, fetcher, { refreshInterval: 5000 })

  return (
    <main className="min-h-screen px-6 py-10 text-slate-100 sm:px-10">
      <div className="mx-auto max-w-7xl space-y-10">
        <header className="rounded-3xl border border-white/10 bg-slate-900/60 p-8 shadow-[0_20px_50px_rgba(15,23,42,0.6)] backdrop-blur">
          <p className="text-xs uppercase tracking-[0.4em] text-emerald-300/80">Realtime control tower</p>
          <h1 className="mt-4 text-3xl font-semibold leading-tight sm:text-4xl">
            MCP ToDo — Live Dashboard
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">
            Monitor task creation, live websocket updates, analytics, tool suggestions and logs from a single pane of glass.
            The pipeline flows from Vercel REST → Upstash Redis → WS Server (Render) → UI.
          </p>
        </header>

        <TaskDashboard initialTasks={tasks || []} apiUrl={apiUrl} />
      </div>
    </main>
  )
}
