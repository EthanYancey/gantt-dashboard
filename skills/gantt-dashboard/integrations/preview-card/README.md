# Local HTML preview-card entry

Codex-style hosts render a local HTML artifact as the globe-icon card with an **Open** button and dropdown. The title comes from the document `<title>`.

Reference `skills/gantt-dashboard/assets/wall/index.html` from an Agent response to produce that card. When opened from `file://`, the page redirects to `http://127.0.0.1:4317/wall`, so the card acts as a launcher for the live wall. Start the service first with `gantt-dashboard wall ensure --no-open`. Appending `?demo=1` keeps the self-contained synthetic demo for offline preview.

The host owns the card chrome and dropdown placement; Gantt Dashboard provides the title, page, and loopback target.
