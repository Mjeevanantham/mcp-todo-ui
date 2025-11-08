import React from 'react'
import useSWR from 'swr'
import { TaskDashboard } from '../components/TaskDashboard'

const fetcher = (url: string) => fetch(url).then(r => r.json())

export default function Home() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000'
  const { data: tasks } = useSWR(`${apiUrl}/tasks`, fetcher, { refreshInterval: 5000 })

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-6xl mx-auto">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold">MCP ToDo — Live Dashboard</h1>
          <p className="text-sm text-gray-600">Realtime pipeline: Vercel REST → Upstash Redis → WS Server (Render) → UI</p>
        </header>

        <TaskDashboard initialTasks={tasks || []} apiUrl={apiUrl} />
      </div>
    </div>
  )
}
