# Browser Dashboard and Local Session Flow

## Overview
A React dashboard that collects E2B launch inputs, runs the backend launch flow, stores the current sandbox session in localStorage, and provides a control panel after launch.

## Goals
- Let the user enter an E2B API key and optional template without leaving the browser.
- Show launch progress and post-launch controls.
- Persist enough session data locally to recover the dashboard after refresh.
- Provide a file explorer rooted at `/home/user`.

## Scope / non-goals
### In scope
- Launch form
- Progress/error feedback
- Active session dashboard
- OpenCode new-tab button
- Pause/resume controls
- File explorer navigation and refresh
- localStorage persistence

### Non-goals
- Rich file editing
- Multi-session tabs
- Authentication system

## User flows / UX / design notes
- Landing view shows app description and launch form.
- After successful launch, the app switches to a dashboard-style page with control cards, status chips, and file browser.
- The OpenCode link is prominent and always available when the URL is known.
- Session restore happens automatically on page load from localStorage.

## Functional requirements
1. Form fields
   - E2B API key input
   - Custom template input with default placeholder `opencode`
2. Launch action
   - Calls backend launch endpoint
   - Shows loading state and step-oriented copy
   - Saves successful session payload to localStorage
3. Active dashboard
   - Shows sandbox id, template, timeout, state, URL readiness, and current path
   - Includes buttons for open in new tab, refresh details, pause, resume, refresh files, and clear local session
4. File explorer
   - Starts at `/home/user`
   - Allows directory navigation down and up
   - Lists file name, type, size, permissions, and modified time
5. Error handling
   - Clear inline error banners for launch or lifecycle failures

## Data model / schema
### Local session object
- `apiKey: string`
- `sandboxId: string`
- `template: string`
- `sandboxState: string`
- `timeoutSeconds: number`
- `homePath: string`
- `currentPath: string`
- `opencodePort: number`
- `opencodeUrl: string`
- `opencodePid: number | null`
- `urlReady: boolean`
- `files: FileEntry[]`

## API contracts
- Uses backend contracts defined in `specs/sandbox-launch/document.md`

## Edge cases / failure modes
- Stored session exists but API key is stale or sandbox no longer exists.
- Resume succeeds but file listing fails.
- OpenCode URL is not ready immediately after resume.
- Directory is empty.

## Acceptance criteria
- User can launch from browser inputs only.
- User can reopen the app and recover the last local session from localStorage.
- Dashboard can pause, resume, and browse files for the active sandbox.
- OpenCode can be opened in a new browser tab from the dashboard.

## Test plan / test cases
- Fresh launch flow from empty state.
- Page reload and local session restore.
- Pause then resume flow.
- Navigate into and back out of nested folders.
- Clear local session and verify reset state.

## Implementation notes
- Keep the UI in a single React app with conditional views instead of adding a router unless needed.
- Use `import.meta.env.VITE_API_BASE_URL` for backend API requests.
- Store local session under a dedicated key like `opencode-e2b-runner-session`.

## Status / open questions
- Status: planned
- Open question: none blocking; direct URL opening is sufficient for the initial release.