import { mcpResource, scopes } from "../../../../lib/mcp-config";
import { getAuthConfig } from "../../../../lib/runtime";

export function GET() {
  const config = getAuthConfig();
  if (!config.mcpEnabled) return new Response(null, { status: 404 });
  const mcpOrigin = config.mcpBaseURL ?? config.baseURL;
  const origin = new URL(mcpOrigin).origin;
  return Response.json({
    resource: mcpResource(mcpOrigin),
    resource_name: "FitnessTrackr",
    resource_documentation: `${origin}/connect`,
    logo_uri: `${origin}/icon-512.png`,
    authorization_servers: [origin],
    scopes_supported: scopes,
    bearer_methods_supported: ["header"],
  });
}
