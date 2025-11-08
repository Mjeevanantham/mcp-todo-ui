# MCP ToDo UI (Next.js)

## Quickstart

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run the dev server:
   ```bash
   npm run dev
   ```
   Open http://localhost:3000

## Environment
The UI reads these variables from `.env.local`:
- `NEXT_PUBLIC_WS_URL` — WebSocket endpoint (Render), e.g. wss://mcp-todo-demo.onrender.com/mcp/ws
- `NEXT_PUBLIC_API_URL` — REST API (Vercel), e.g. https://mcp-todo-demo.vercel.app

## Notes
- The UI subscribes to `tasks` channel and displays live events.
- For production, secure token provisioning and server-side analytics are recommended.
