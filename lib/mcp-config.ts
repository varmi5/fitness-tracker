export const readScope = "fitness:read";
export const writeScope = "fitness:write";
export const settingsScope = "fitness:settings:write";
export const scopes = [readScope, writeScope, settingsScope];

export const mcpResource = (baseURL: string) => new URL("/mcp", baseURL).href;
export const metadataURL = (baseURL: string) => new URL("/.well-known/oauth-protected-resource/mcp", baseURL).href;

export const allowedMcpClientOrigins = [
  "https://chatgpt.com",
  "https://claude.ai",
  "https://claude.com",
  "https://gemini.google.com",
  "https://vertexaisearch.cloud.google.com",
  "https://oauth-redirect.googleusercontent.com",
  "https://agent.meta.ai",
  "https://muse.ai",
  "https://platform.muse.ai",
  "https://meta.ai",
  "https://www.meta.ai",
  "https://ai.meta.com",
] as const;

export function allowedMcpCallback(value: string) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol === "https:") {
      if (url.origin === "https://chatgpt.com") {
        return (
          url.pathname === "/connector_platform_oauth_redirect" ||
          /^\/connector\/oauth\/[\w-]+$/.test(url.pathname) ||
          /^\/oauth\/callback(?:\/[\w-]+)?$/.test(url.pathname)
        );
      }
      if (url.origin === "https://claude.ai" || url.origin === "https://claude.com") {
        return (
          url.pathname === "/api/mcp/auth_callback" ||
          /^\/oauth\/callback(?:\/[\w-]+)?$/.test(url.pathname)
        );
      }
      if (
        url.origin === "https://oauth-redirect.googleusercontent.com" ||
        url.origin === "https://oauth-redirect-sandbox.googleusercontent.com" ||
        url.origin === "https://oauth-redirect-test.googleusercontent.com"
      ) {
        return /^\/r\/[\w.-]+(?:\/[\w.-]+)*$/.test(url.pathname);
      }
      if (url.origin === "https://vertexaisearch.cloud.google.com") {
        return (
          url.pathname === "/oauth-redirect" ||
          /^\/oauth-redirect\/[\w.-]+$/.test(url.pathname)
        );
      }
      if (url.origin === "https://gemini.google.com") {
        return /^\/oauth\/callback(?:\/[\w-]+)?$/.test(url.pathname);
      }
      if (
        url.origin === "https://agent.meta.ai" ||
        url.origin === "https://muse.ai" ||
        url.origin === "https://meta.ai" ||
        url.origin === "https://www.meta.ai"
      ) {
        return (
          url.pathname === "/api/hatch/oauth/callback" ||
          /^\/oauth\/callback(?:\/[\w-]+)?$/.test(url.pathname)
        );
      }
      if (url.origin === "https://platform.muse.ai") {
        return (
          url.pathname === "/oauth/credential-test/callback" ||
          /^\/oauth\/callback(?:\/[\w-]+)?$/.test(url.pathname)
        );
      }
      return false;
    }
    return (
      url.protocol === "http:" &&
      ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) &&
      Boolean(url.port) &&
      (url.pathname === "/callback" || url.pathname === "/oauth/callback")
    );
  } catch {
    return false;
  }
}
