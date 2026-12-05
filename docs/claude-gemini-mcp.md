# Connect FitnessTrackr to Claude & Gemini

- **Endpoint:** `https://<your-domain>/mcp` (remote Streamable HTTP, OAuth 2.1 + PKCE `S256`, Dynamic Client Registration)
- **Hosting:** Zero extra NAS containers or RAM (reuses `/mcp` with `FITNESS_MCP_ENABLED=true`)
- **Cloudflare:** Browser Integrity Check is already bypassed for `/mcp`, `/.well-known/*`, `/api/auth/oauth2/*`, and `/api/auth/jwks` on `fitnesstrackr.co.uk` and `fitness.hadamardsecurities.com`
- **Scopes:** `fitness:read fitness:write offline_access` (optional settings write: `fitness:settings:write`)

## Claude

- **Web / Desktop / Mobile:**
  - Open `https://claude.ai/settings/connectors` → **Add custom connector**
  - Paste `https://<your-domain>/mcp`
  - Sign in to FitnessTrackr and approve permissions
  - Turn on **FitnessTrackr** inside any Claude chat
- **Claude Code CLI:**
  ```sh
  claude mcp add --transport http fitnesstrackr https://<your-domain>/mcp
  ```
- **Allowed callbacks ([`lib/mcp-config.ts`](../lib/mcp-config.ts)):**
  - `https://claude.ai/api/mcp/auth_callback`
  - `https://claude.com/api/mcp/auth_callback`
  - Localhost loopback (`/callback` and `/oauth/callback`)

## Google Gemini

- **Gemini Web (`https://gemini.google.com`):**
  - Go to **Settings & help → Connected Apps / Custom Apps → Add a custom app**
  - Requires a personal Google account with Keep Activity turned on where supported
  - Paste `https://<your-domain>/mcp` and complete OAuth
- **Gemini CLI:**
  ```sh
  gemini mcp add --transport http --scope user fitnesstrackr https://<your-domain>/mcp
  ```
  - Open `gemini` and run `/mcp auth fitnesstrackr`
- **Gemini Enterprise (Google Cloud Console):**
  - Go to **Gemini Enterprise → Data stores → Custom MCP Server** and register `https://<your-domain>/mcp`
- **Allowed callbacks ([`lib/mcp-config.ts`](../lib/mcp-config.ts)):**
  - `https://oauth-redirect.googleusercontent.com/r/*` (`-sandbox` and `-test` variants included)
  - `https://vertexaisearch.cloud.google.com/oauth-redirect`
  - `https://gemini.google.com/oauth/callback`
  - Localhost loopback (`/callback` and `/oauth/callback`)

## Revoke Access

- **In FitnessTrackr:** **Settings → AI Assistants · LLMs (MCP) → Revoke MCP access**
- **In Claude / Gemini:** Disconnect the connector in app settings
