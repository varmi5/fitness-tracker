export const readScope = "fitness:read";
export const writeScope = "fitness:write";
export const settingsScope = "fitness:settings:write";
export const scopes = [readScope, writeScope, settingsScope];

export const mcpResource = (baseURL: string) => new URL("/mcp", baseURL).href;
export const metadataURL = (baseURL: string) => new URL("/.well-known/oauth-protected-resource/mcp", baseURL).href;

export const allowedMcpClientOrigins = [
  "https://chatgpt.com",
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
      url.pathname === "/callback"
    );
  } catch {
    return false;
  }
}
