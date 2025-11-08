# Frontend Integration Guide

This document summarizes everything the frontend UI needs in order to integrate with the MCP ToDo backend stack.

---

## Overview
- **REST API (Vercel)**: `https://mcp-todo-demo.vercel.app`
- **WebSocket MCP server (Render)**: `wss://mcp-todo-demo.onrender.com/mcp/ws`
- **Real-time bus**: Upstash Redis (internal to backend)

Frontend consumes REST for mutations/queries and maintains a WebSocket connection for live task updates.

---

## Environment Variables (Frontend)
Set these in your frontend project (e.g. Next.js `.env.local`):

```env
NEXT_PUBLIC_API_BASE_URL=https://mcp-todo-demo.vercel.app
NEXT_PUBLIC_WS_URL=wss://mcp-todo-demo.onrender.com/mcp/ws
```

If your UI requires an auth token at build time, keep it server-side. Typically, the frontend fetches a short-lived JWT via `/token`.

---

## REST Endpoints

All endpoints live under `NEXT_PUBLIC_API_BASE_URL`.

| Method | Path            | Description                                      | Auth |
| ------ | --------------- | ------------------------------------------------ | ---- |
| GET    | `/health`       | Health check; returns `{ "status": "ok" }`.      | No   |
| GET    | `/tasks`        | Returns array of tasks.                          | No   |
| POST   | `/tasks`        | Creates task; body `{ title, assignee? }`.       | No   |
| PUT    | `/tasks/:id`    | Updates task fields (`title`, `done`, `assignee`).| No   |
| GET    | `/token`        | Issues a JWT for WebSocket auth (1h expiry).     | No   |

### Request/Response Shapes
- **Task object**:
  ```json
  {
    "id": "uuid",
    "title": "string",
    "done": false,
    "assignee": "optional string",
    "updatedAt": "ISO timestamp"
  }
  ```
- **Create Task** (`POST /tasks`):
  ```json
  {
    "title": "New task",
    "assignee": "optional string"
  }
  ```
  Response: `201` with Task object.
- **Update Task** (`PUT /tasks/:id`):
  ```json
  {
    "title": "Updated title",
    "done": true,
    "assignee": "bob"
  }
  ```
  Response: `200` with updated Task object.

---

## WebSocket (MCP JSON-RPC)

### Connection
- URL: `${NEXT_PUBLIC_WS_URL}?token=<jwt>`
- Token is retrieved via `GET /token`.
- Protocol: standard WebSocket, JSON-RPC 2.0 messages.

### Initial handshake
On connect the server sends:
```json
{
  "jsonrpc": "2.0",
  "id": null,
  "result": {
    "hello": "mcp-todo-demo",
    "sessionId": "<uuid>",
    "capabilities": ["callTool", "subscribe", "unsubscribe"]
  }
}
```

### Subscribe to task updates
Send:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "subscribe",
  "params": { "channel": "tasks" }
}
```
Success response:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": { "subscribed": "tasks" }
}
```

### Notifications
When tasks change, the server pushes:
```json
{
  "jsonrpc": "2.0",
  "method": "notification",
  "params": {
    "channel": "tasks",
    "payload": {
      "type": "created" | "updated",
      "task": { /* Task object */ }
    }
  }
}
```

### Tools
Optional JSON-RPC helpers:
- `callTool` with `tool: "listTasks"` returns latest tasks.
- `callTool` with `tool: "suggestAssignee"`, `params: { title }` returns `{ suggested: string }`.

---

## CORS / Allowed Origins
Backend CORS allows:
- `https://mcp-todo-ui.vercel.app`
- `http://localhost:3000` (for local dev)

Ensure frontend requests originate from one of these; otherwise they will be rejected with `Not allowed by CORS`.

---

## Recommended Frontend Flow
1. **Page load**: fetch initial tasks (`GET /tasks`).
2. **Acquire JWT**: call `/token` (server-side or via API route) and store the token in memory (not localStorage).
3. **Open WebSocket**: connect to Render URL with the token, handle handshake.
4. **Subscribe**: send `subscribe` request for `tasks`.
5. **Render notifications**: on `notification`, merge the task payload into local state.
6. **Mutations**: POST/PUT via REST; the resulting Redis pub/sub event will bounce back through the WebSocket for real-time updates.

---

## Local Testing Checklist
- Backend running locally (`npm run dev`).
- Frontend `.env.local` pointing to local API/WS (e.g. `http://localhost:3000`, `ws://localhost:3000/mcp/ws` if running everything locally).
- Run frontend dev server (`npm run dev`) and confirm:
  - Initial task list loads.
  - Creating/updating tasks updates instantly via WebSocket.

---

## Deployment Notes
- **Secrets**: `REDIS_URL`, `JWT_SECRET` set in both Vercel (REST) and Render (WS).
- **Frontend**: point to production endpoints using `NEXT_PUBLIC_*` variables.
- **Token rotation**: if JWT secret rotates, both Vercel and Render must be redeployed. Frontend should refetch tokens on any 401 or WebSocket close to recover.

---

## Troubleshooting
- **403 CORS error**: confirm request origin matches allowed list.
- **401 WebSocket**: token expired or secrets mismatched; refetch `/token`.
- **No notifications**: check Render logs; ensure Redis URL matches and Upstash is reachable.
- **Duplicate events**: notifications are idempotent; de-duplicate via `task.id`.


