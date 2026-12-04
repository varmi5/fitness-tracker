# Connect FitnessTrackr to Meta Muse

Meta Muse (`https://ai.meta.com/muse/`) uses the **same remote Streamable HTTP MCP server** at `/mcp` that FitnessTrackr already exposes for ChatGPT — with OAuth 2.1 Authorization Code + PKCE (`S256`) and RFC 7591 Dynamic Client Registration.

There is **no extra container, background worker, or separate MCP process** to run on the NAS.

## Prerequisites on FitnessTrackr

- Set `FITNESS_MCP_ENABLED=true` in Coolify (no new environment variables required).
- Verify public discovery metadata responds cleanly with `200`:
  - `/.well-known/oauth-protected-resource/mcp`
  - `/.well-known/oauth-authorization-server`
- Allowed Meta Muse OAuth callback URIs are pre-whitelisted in [`lib/mcp-config.ts`](../lib/mcp-config.ts):
  - `https://agent.meta.ai/api/hatch/oauth/callback`
  - `https://muse.ai/api/hatch/oauth/callback`
  - `https://meta.ai/api/hatch/oauth/callback`
  - `https://www.meta.ai/api/hatch/oauth/callback`
  - `https://platform.muse.ai/oauth/credential-test/callback`

## Option 1: Use immediately as a Custom Connector (no review wait)

1. Open FitnessTrackr **Settings → AI Assistants · LLMs (MCP) → Meta Muse** (or onboarding Step 4) and copy the setup prompt, or copy your `/mcp` URL (for example `https://fitnesstrackr.co.uk/mcp`).
2. In Meta Muse (`https://ai.meta.com/muse/` / `muse.ai`), either:
   - **Via chat prompt:** Paste:
     ```text
     Create a custom connector for FitnessTrackr.
     Transport: remote streamable HTTP
     URL: https://<your-domain>/mcp
     Auth: OAuth
     Scopes: fitness:read fitness:write offline_access
     ```
   - **Via Settings:** Open **Settings → Connectors → Add custom connector**, paste `https://<your-domain>/mcp`, and select **OAuth**.
3. Sign in to your FitnessTrackr account and approve `fitness:read`, `fitness:write`, and `offline_access` (and optionally `fitness:settings:write` if you want Muse to adjust targets/reminders).
4. Test with **“What have I eaten today?”** or upload a meal photo and ask **“Estimate this meal, then log it.”**

## Option 2: Public Muse Directory Submission (`platform.muse.ai`)

If you want FitnessTrackr listed in the public Meta Muse Connector Directory:

1. Open **`https://platform.muse.ai`** and complete business verification.
2. Choose **MCP Server** as the connector type:
   - **MCP Endpoint URL:** `https://<your-domain>/mcp` (Streamable HTTP)
   - **Authentication:** OAuth 2.1 with PKCE (`S256`) and Dynamic Client Registration (`/.well-known/oauth-protected-resource/mcp` + `/.well-known/oauth-authorization-server`)
   - **Default Scopes:** `fitness:read fitness:write offline_access` (optional settings scope: `fitness:settings:write`)
   - Meta's portal credential-test callback (`https://platform.muse.ai/oauth/credential-test/callback`) and production callbacks are already permitted.
3. Supply listing assets and links already hosted by FitnessTrackr:
   - **Icon (512×512 PNG):** `https://<your-domain>/icon-512.png`
   - **Privacy Policy:** `https://<your-domain>/privacy`
   - **Terms of Service:** `https://<your-domain>/terms`
   - **Support:** `https://<your-domain>/support`
4. Complete the security/data-processing questionnaire and provide a test account if requested by Meta's reviewers.

## Revoking Access

Revoke tokens at any time from FitnessTrackr **Settings → AI Assistants · LLMs (MCP) → Revoke MCP access**, and disconnect the connector inside Meta Muse **Settings → Connectors**.
