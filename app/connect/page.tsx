import plugin from "../../plugins/mcp-logger/plugin.json";
import { getInstanceConfig } from "../../lib/instance-config";
import { buildMuseSetupPrompt } from "../../lib/onboarding";

export const dynamic = "force-dynamic";

export default function Page() {
  const { mcpUrl, operatorName, hostingLocation } = getInstanceConfig();
  const musePrompt = buildMuseSetupPrompt(mcpUrl);
  return (
    <main className="shell" style={{ maxWidth: 760, padding: "2rem 1.25rem", lineHeight: 1.7, overflowWrap: "anywhere" }}>
      <h1>Connect FitnessTrackr to AI Assistants (LLMs)</h1>
      <p>FitnessTrackr is a free personal project by {operatorName}, hosted on {hostingLocation}. Track meals, nutrition targets, energy and measurements in your own account using ChatGPT, Meta Muse, or compatible OAuth 2.1 MCP clients.</p>
      <p><strong>Server URL (MCP):</strong> <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code></p>

      <h2>ChatGPT (web and mobile)</h2>
      <ol>
        <li><a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">Use this link to open ChatGPT on the web</a>. Add a custom MCP server where your account supports it.</li>
        <li>Use this server URL: <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code>. Select OAuth and sign in to your own FitnessTrackr account.</li>
        <li>Approve the permissions you want. Start a new chat and enable FitnessTrackr.</li>
        <li>Open the ChatGPT phone app using the same account and enable FitnessTrackr in your chat.</li>
      </ol>
      <p>For package-based installation, <a href={`/fitnesstrackr-plugin.zip?v=${plugin.version}`} download={`fitnesstrackr-plugin-${plugin.version}.zip`}>download the FitnessTrackr plugin (v{plugin.version})</a>. Availability depends on your ChatGPT account and workspace. This downloadable package is not yet an approved public directory listing.</p>

      <h2>Meta Muse (web and app)</h2>
      <ol>
        <li><strong>Option A (via Muse chat):</strong> Open <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a> and send this setup prompt:
          <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{musePrompt}</pre>
        </li>
        <li><strong>Option B (via Muse Settings):</strong> Open Muse → <strong>Settings → Connectors → Add custom connector</strong>, enter <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code>, and choose <strong>OAuth</strong>.</li>
        <li>Sign in to your FitnessTrackr account and approve permissions (<code>fitness:read</code>, <code>fitness:write</code>, and <code>offline_access</code>).</li>
      </ol>
      <p>Existing connections keep their existing permissions. Reconnect and approve settings access to let your AI assistant change targets or reminder schedules. Meals and diary records remain in your account.</p>

      <h2>Phone reminders</h2>
      <p>On iPhone, add this website to your Home Screen in Safari, open it from there, and use Settings → Meal reminders → Enable on this phone. Permission is optional and reminders are configured separately for each user.</p>
      <p><a href="/">Open FitnessTrackr</a> · <a href="/connect">Connect</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></p>
    </main>
  );
}
