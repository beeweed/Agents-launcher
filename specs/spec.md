# OpenCode E2B Runner Spec

## Project overview
A fullstack application that lets a user create an E2B sandbox from the browser, optionally choose a custom E2B sandbox template, install OpenCode inside that sandbox, launch the OpenCode web UI on port 4096, and manage the sandbox from a browser dashboard.

## Goals
- Launch OpenCode in an E2B sandbox directly from a web app.
- Accept the E2B API key in the UI instead of requiring server-side secrets.
- Support a custom E2B sandbox template input.
- Keep the app database-free and use browser localStorage for lightweight session persistence.
- Provide a post-launch dashboard with OpenCode link, sandbox pause/resume controls, and a file explorer rooted at `/home/user`.

## Design direction
- Distinctive dark, terminal-inspired interface with strong visual hierarchy.
- Two-step experience: launch form, then active sandbox dashboard.
- Clean operational feedback for sandbox creation, installation, launch, and errors.

## Technical stack decisions
- Frontend: React 19 + Vite + TypeScript.
- Backend: FastAPI on current Python runtime.
- Persistence: localStorage only for browser-side session restore.
- Sandbox provider: E2B via user-supplied API key.
- OpenCode runtime: install with `npm i -g opencode-ai`, run with `opencode web --hostname 0.0.0.0 --port 4096`.
- Sandbox timeout: 3600 seconds.
- Frontend-to-backend config: `frontend/.env` with `VITE_API_BASE_URL` set to the exposed backend URL.

## Architecture rules
- Backend remains stateless with respect to user accounts and database persistence.
- Every backend sandbox action must accept the E2B API key from the request payload or query parameters.
- Frontend stores only the active browser session in localStorage.
- `/home/user` is the root path for the visible file explorer.
- Default sandbox template is `opencode` unless the user provides a custom template.
- Launch flow must create the sandbox, ensure the timeout is 1 hour, install OpenCode, start OpenCode web on port 4096, and return the public URL.
- Resume flow must reconnect to the sandbox and revalidate the OpenCode URL.

## Feature list
| Feature | Status | Spec |
| --- | --- | --- |
| Sandbox launch and lifecycle API | done | [specs/sandbox-launch/document.md](specs/sandbox-launch/document.md) |
| Browser dashboard and local session flow | done | [specs/session-dashboard/document.md](specs/session-dashboard/document.md) |