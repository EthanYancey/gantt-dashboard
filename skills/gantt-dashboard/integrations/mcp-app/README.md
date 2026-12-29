# Gantt Progress Wall MCP App

Run `scripts/lib/wall-mcp-server.mjs` as a stdio MCP server. It exposes `open_progress_wall` with the MCP Apps resource `ui://gantt-wall/wall.html`, plus snapshot, close, reopen, and board tools. Register the absolute script path in a compatible MCP Apps host. The same wall service and local registry are used.

Example client configuration:

```json
{ "mcpServers": { "gantt-wall": { "command": "node", "args": ["/absolute/path/to/skills/gantt-dashboard/scripts/lib/wall-mcp-server.mjs"] } } }
```

The MCP App is rendered only by hosts that implement MCP Apps. Availability of a fixed toolbar entry or PiP varies by host and version.
