# Connect FitnessTrackr to Meta Muse

- **Endpoint:** `https://<your-domain>/mcp` (remote Streamable HTTP, OAuth 2.1 + PKCE `S256`, Dynamic Client Registration)
- **Hosting:** Zero extra NAS containers or RAM (reuses `/mcp` with `FITNESS_MCP_ENABLED=true`)
- **Cloudflare:** Browser Integrity Check is already bypassed for `/mcp`, `/.well-known/*`, `/api/auth/oauth2/*`, and `/api/auth/jwks` on `fitnesstrackr.co.uk` and `fitness.hadamardsecurities.com`

## Option 1: Custom Connector (use right away)

- **Fastest (via Muse chat):**
  - Open `https://ai.meta.com/muse/` (`muse.ai`) and paste:
    ```text
    Create a custom connector for FitnessTrackr.
    Transport: remote streamable HTTP
    URL: https://<your-domain>/mcp
    Auth: OAuth
    Scopes: fitness:read fitness:write offline_access
    ```
- **Via Muse Settings:**
  - Go to **Settings → Connectors → Add custom connector**
  - Paste `https://<your-domain>/mcp` and select **OAuth**
- **Sign in & test:**
  - Log in to FitnessTrackr and approve `fitness:read`, `fitness:write`, `offline_access`
  - Ask **“What have I eaten today?”** or upload a meal photo and say **“Estimate this meal, then log it.”**

## Option 2: Public Directory (`https://platform.muse.ai`)

- **Connector type:** MCP Server (Streamable HTTP)
- **Endpoint URL:** `https://<your-domain>/mcp`
- **OAuth discovery:** `/.well-known/oauth-protected-resource/mcp` & `/.well-known/oauth-authorization-server`
- **Pre-whitelisted callbacks ([`lib/mcp-config.ts`](../lib/mcp-config.ts)):**
  - `https://agent.meta.ai/api/hatch/oauth/callback`
  - `https://muse.ai/api/hatch/oauth/callback`
  - `https://meta.ai/api/hatch/oauth/callback` & `https://www.meta.ai/api/hatch/oauth/callback`
  - `https://platform.muse.ai/oauth/credential-test/callback`
- **Listing links already hosted:** `/icon-512.png`, `/privacy`, `/terms`, `/support`

## Revoke Access

- **In FitnessTrackr:** **Settings → AI Assistants · LLMs (MCP) → Revoke MCP access**
- **In Meta Muse:** Disconnect under **Settings → Connectors**
