# Sandbox Launch and Lifecycle API

## Overview
Backend endpoints that create and manage E2B sandboxes, install and launch OpenCode web, expose sandbox metadata to the frontend, and support pause/resume plus file browsing.

## Goals
- Create a sandbox from a default or custom E2B template.
- Apply a 1-hour timeout and pause-capable lifecycle.
- Install OpenCode with npm when the sandbox is launched.
- Start OpenCode web on port 4096 and return a browser-ready public URL.
- Support pause, resume, status inspection, and `/home/user` directory listing.

## Scope / non-goals
### In scope
- E2B sandbox creation
- Sandbox timeout/lifecycle handling
- OpenCode install and launch commands
- Public URL construction via E2B SDK
- Directory listing for `/home/user` and subfolders
- Pause/resume/status endpoints

### Non-goals
- Multi-user auth system
- Database persistence
- File editing or upload UI
- Billing or sandbox sharing

## User flows / UX / design notes
- User submits E2B API key and optional template.
- Backend creates sandbox, runs install command, launches OpenCode web, waits for readiness, then returns launch payload.
- User can refresh files, pause sandbox, resume sandbox, and reopen OpenCode in a new tab.

## Functional requirements
1. `POST /api/sandboxes/launch`
   - Accepts `apiKey`, `template`, and optional `homePath`.
   - Uses template input when supplied, otherwise falls back to `opencode`.
   - Creates sandbox with timeout `3600`, lifecycle `{ on_timeout: "pause", auto_resume: true }`, internet access enabled, and public traffic allowed.
   - Runs preflight checks for Node/npm availability.
   - Creates a lightweight `xdg-open` shim if needed so `opencode web` can start in headless environments.
   - Runs `npm i -g opencode-ai`.
   - Starts `opencode web --hostname 0.0.0.0 --port 4096` as a background process from `/home/user`.
   - Waits until the returned public URL responds.
   - Returns sandbox id, timeout, template used, opencode URL, command pid, current sandbox state, and initial file listing.
2. `POST /api/sandboxes/pause`
   - Pauses the sandbox by sandbox id.
3. `POST /api/sandboxes/resume`
   - Reconnects to the paused sandbox, restores timeout to `3600`, checks whether the OpenCode URL responds, and relaunches OpenCode if needed.
4. `GET /api/sandboxes/{sandbox_id}`
   - Returns sandbox metadata and URL readiness.
5. `GET /api/sandboxes/{sandbox_id}/files`
   - Lists entries for a requested path, default `/home/user`.
   - Prevents traversing above `/home/user`.

## Data model / schema
### Launch request
- `apiKey: string`
- `template?: string`

### Launch response
- `sandboxId: string`
- `template: string`
- `sandboxState: string`
- `timeoutSeconds: number`
- `homePath: string`
- `opencodePort: number`
- `opencodeUrl: string`
- `opencodePid: number | null`
- `urlReady: boolean`
- `files: FileEntry[]`
- `message: string`

### FileEntry
- `name: string`
- `path: string`
- `type: "file" | "dir" | "unknown"`
- `size: number`
- `permissions: string`
- `modifiedTime: string`

## API contracts
### `POST /api/sandboxes/launch`
- 200: launch payload
- 400: missing key, invalid path, or unsupported state
- 502: E2B/OpenCode command failure

### `POST /api/sandboxes/pause`
- Body: `apiKey`, `sandboxId`
- 200: paused state summary

### `POST /api/sandboxes/resume`
- Body: `apiKey`, `sandboxId`, `opencodeUrl`, `template?`
- 200: resumed state summary, refreshed file list, validated URL

### `GET /api/sandboxes/{sandboxId}`
- Query: `apiKey`, `opencodeUrl?`
- 200: current state summary

### `GET /api/sandboxes/{sandboxId}/files`
- Query: `apiKey`, `path=/home/user`
- 200: directory listing

## Edge cases / failure modes
- Invalid E2B API key.
- Custom template missing Node or npm.
- Install command timeout or npm failure.
- OpenCode process starts but URL never becomes reachable.
- Paused sandbox resumes but OpenCode is no longer running.
- Path traversal attempts outside `/home/user`.

## Acceptance criteria
- Launching from the app produces a reachable OpenCode URL.
- Pause and resume work without a database.
- `/home/user` contents can be browsed from the dashboard.
- Errors are returned with actionable messages.

## Test plan / test cases
- Launch with default template and valid key.
- Launch with a custom template value.
- Pause and resume an existing sandbox.
- Browse `/home/user` and a nested directory.
- Trigger an invalid path and confirm 400.
- Trigger a bad API key and confirm error reporting.

## Implementation notes
- Use Python E2B SDK for sandbox lifecycle, filesystem, commands, and public host generation.
- Probe the OpenCode URL with HTTP polling until a response is available.
- Prefer SDK overloads like `Sandbox.connect(sandbox_id, api_key=...)` and `Sandbox.pause(sandbox_id, api_key=...)`.
- Use helper functions to normalize filesystem entries and path validation.

## Status / open questions
- Status: done
- Open question: whether every custom template used by the user includes Node/npm; backend should surface this clearly when missing.