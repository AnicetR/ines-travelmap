#!/usr/bin/env tsx
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { findConnection } from './connection'

/**
 * Thin MCP server over stdio. The tools live inside the running Trip Map Studio app
 * (so they share its database, routers and throttle); this process only forwards.
 * Nothing but MCP protocol may be written to stdout.
 */
const server = new Server({ name: 'trip-map-studio', version: '0.1.0' }, { capabilities: { tools: {} } })

async function api(path: string, init?: RequestInit) {
  const c = await findConnection()
  const r = await fetch(`http://127.0.0.1:${c.port}${path}`, {
    ...init, headers: { 'x-tms-token': c.token, 'content-type': 'application/json', ...(init?.headers ?? {}) }
  })
  return { ok: r.ok, body: (await r.json().catch(() => ({}))) as any }
}

server.setRequestHandler(ListToolsRequestSchema, async () => {
  const { ok, body } = await api('/api/tools')
  if (!ok) throw new Error('Could not list tools from Trip Map Studio.')
  return { tools: body }
})

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    const { ok, body } = await api(`/api/tools/${encodeURIComponent(req.params.name)}`, { method: 'POST', body: JSON.stringify(req.params.arguments ?? {}) })
    if (!ok) return { isError: true, content: [{ type: 'text', text: body.error ?? 'Tool failed' }] }
    const r = body.result
    return { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: (e as Error).message }] }
  }
})

await server.connect(new StdioServerTransport())
