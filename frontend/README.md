# Okligon workspace

A collaborative workspace and project management frontend: a collapsible sand sidebar, soft cards,
serif headlines and a terracotta accent.

```powershell
npm install
npm run dev
```

Open http://localhost:5173.

## Demo mode

- Sign-in is pre-filled; any email with a 5+ character password works.
- 2FA codes: any 6 digits except `000000`. Recovery code format: `ABCD-2345`.
- Data is mocked in the browser and kept per tab (`sessionStorage`), so reloads keep your edits. Close the tab to reset.
- Chat replies are simulated.

## Connecting the backend

1. Copy `.env.example` to `.env.local` and set `VITE_USE_MOCK=false`.
2. Start the backend with its `http` launch profile (port 5243). `vite.config.ts` proxies `/api` to it.
3. For password-reset emails, set `FrontendUrl` in the backend settings to this app's address, e.g. `http://localhost:5173`.

**Connected** (they follow the backend's controllers and DTOs):

- Auth, session and profile.
- Workspaces (list, create, rename, delete), members and roles, and outgoing workspace invitations.
- Projects and tasks, including reserving tasks, and the projects and tasks on the overview.

**Sample data in both modes:** files, chat, calendar, notifications, trash, the overview's events and storage, and
admin. With the real API every workspace shows the same demo content, kept in the browser; nothing there is sent
to the server. Incoming invitations and ownership transfer are shown in demo mode only.

- `src/api/authClient.ts`: the axios instance, token refresh and logout.
- `src/api/session.ts`: token storage (`localStorage`, shared across tabs).
- `src/api/auth.ts`, `src/api/users.ts`, `src/api/authTypes.ts`: account endpoints and DTOs.
- `src/api/workspaces.ts`: the workspace service, with `workspacesApi.ts` (real), `workspacesMock.ts` (demo)
  and `workspaceTypes.ts` (DTOs).
- `src/api/workspaceToken.ts`: the workspace-scoped token from `POST /workspaces/{id}/switch`. Permission-protected
  endpoints need it, and the UI reads its permissions to enable or disable controls.
- `src/api/sample.ts`: shows demo content under real workspace and user ids.
- `src/api/services.ts`, `src/api/types.ts`: projects and tasks (with `projectsMock.ts` for demo mode), and the
  not yet connected modules.

Tasks can be restricted to a role. The server hides them from other members and checks the role on reservation.
The app doesn't know your own project roles, and the role list is only readable with `task.create` or
`task.edit`, so others see a restricted task without its role's name.

Backend limits visible in the UI: there are no endpoints for project members, task comments or project labels, so
the UI has none; projects have no colour; assignees are named from the workspace member list; the member list has
no email addresses; role names are only readable with
`workspace.roles.manage`; a workspace's description is never returned, so saving workspace details replaces it.

Tokens come back in the response body, so they are readable by scripts on this origin. Permission checks in
the UI are cosmetic: the server must enforce them. Chat updates are simulated, while the backend exposes SignalR.

## Layout

```
src/
  api/            REST client, services, types, mock server
  features/       one folder per area (auth, projects, chat, calendar, files, ...)
  components/ui/  buttons, forms, modals, drawers, skeletons
  components/layout/  the app shell and shared header pieces
  lib/motion.ts   shared motion settings
  styles/         base.css (design tokens and component classes)
```
