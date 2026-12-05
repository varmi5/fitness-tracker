import plugin from "../../plugins/mcp-logger/plugin.json";
import { getInstanceConfig } from "../../lib/instance-config";
import { buildClaudeCliCommand, buildGeminiCliCommand, buildMuseSetupPrompt, LLM_INSTRUCTION_PLACEMENT, LLM_MCP_INSTRUCTIONS } from "../../lib/onboarding";

export const dynamic = "force-dynamic";

export default function Page() {
  const { mcpUrl, operatorName, hostingLocation } = getInstanceConfig();
  const musePrompt = buildMuseSetupPrompt(mcpUrl);
  const claudeCli = buildClaudeCliCommand(mcpUrl);
  const geminiCli = buildGeminiCliCommand(mcpUrl);
  return (
    <main className="shell" style={{ maxWidth: 760, padding: "2rem 1.25rem", lineHeight: 1.7, overflowWrap: "anywhere" }}>
      <h1>Connect FitnessTrackr to AI Assistants (LLMs)</h1>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>Host:</strong> Free personal project by {operatorName} on {hostingLocation}.</li>
        <li><strong>Server URL (MCP):</strong> <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code></li>
        <li><strong>Auth:</strong> OAuth 2.1 + PKCE with Dynamic Client Registration (scopes: <code>fitness:read</code>, <code>fitness:write</code>, <code>offline_access</code>).</li>
      </ul>

      <h2>ChatGPT (web &amp; mobile)</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li>Open <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">ChatGPT Plugins</a> on the web → <strong>+</strong> → <strong>Add custom MCP server</strong>.</li>
        <li>Paste <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code> and select <strong>OAuth</strong>.</li>
        <li>Sign in to FitnessTrackr and approve permissions.</li>
        <li>Open the ChatGPT phone app with the same account and enable <strong>FitnessTrackr</strong> in a chat.</li>
        <li><strong>Optional plugin ZIP:</strong> <a href={`/fitnesstrackr-plugin.zip?v=${plugin.version}`} download={`fitnesstrackr-plugin-${plugin.version}.zip`}>Download plugin v{plugin.version}</a> (private package; availability depends on workspace policy).</li>
      </ul>

      <h2>Claude (web, desktop, mobile &amp; Claude Code)</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>Web / Desktop / Mobile:</strong> Open <a href="https://claude.ai/settings/connectors" target="_blank" rel="noreferrer">claude.ai/settings/connectors</a> → <strong>Add custom connector</strong>.</li>
        <li>Paste <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code>, sign in to FitnessTrackr, and approve permissions.</li>
        <li>Enable <strong>FitnessTrackr</strong> in any Claude web, desktop, or phone chat.</li>
        <li><strong>Claude Code CLI:</strong>
          <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{claudeCli}</pre>
        </li>
      </ul>

      <h2>Gemini (web, CLI &amp; Enterprise)</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>Gemini Web:</strong> Open <a href="https://gemini.google.com" target="_blank" rel="noreferrer">gemini.google.com</a> → <strong>Settings &amp; help → Connected Apps / Custom Apps → Add a custom app</strong>.</li>
        <li>Paste <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code> and complete OAuth (personal Google account + Keep Activity on).</li>
        <li><strong>Gemini CLI:</strong> Run the command below, open <code>gemini</code>, then run <code>/mcp auth fitnesstrackr</code>:
          <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{geminiCli}</pre>
        </li>
        <li><strong>Gemini Enterprise:</strong> Google Cloud Console → <strong>Gemini Enterprise → Data stores → Custom MCP Server</strong> → paste <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code>.</li>
      </ul>

      <h2>Meta Muse (web &amp; app)</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>Fastest (Muse chat):</strong> Open <a href="https://ai.meta.com/muse/" target="_blank" rel="noreferrer">Meta Muse</a> and paste this prompt:
          <pre className="prompt-preview-box" style={{ marginTop: ".5rem" }}>{musePrompt}</pre>
        </li>
        <li><strong>Muse Settings:</strong> Open Muse → <strong>Settings → Connectors → Add custom connector</strong> → paste <code style={{ overflowWrap: "anywhere", wordBreak: "break-all" }}>{mcpUrl}</code> → choose <strong>OAuth</strong>.</li>
        <li>Sign in to FitnessTrackr and approve permissions.</li>
      </ul>

      <h2>Meal-logging instructions (optional)</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>ChatGPT:</strong> {LLM_INSTRUCTION_PLACEMENT.chatgpt}</li>
        <li><strong>Claude:</strong> {LLM_INSTRUCTION_PLACEMENT.claude}</li>
        <li><strong>Gemini:</strong> {LLM_INSTRUCTION_PLACEMENT.gemini}</li>
        <li><strong>Meta Muse:</strong> {LLM_INSTRUCTION_PLACEMENT.muse}</li>
      </ul>
      <pre className="prompt-preview-box">{LLM_MCP_INSTRUCTIONS}</pre>

      <h2>Permissions &amp; phone reminders</h2>
      <ul className="connector-steps" style={{ listStyle: "disc" }}>
        <li><strong>Upgrade permissions:</strong> Reconnect and approve settings access to let assistants update nutrition targets or reminders.</li>
        <li><strong>Revoke anytime:</strong> Open FitnessTrackr <strong>Settings → AI Assistants · LLMs (MCP) → Revoke MCP access</strong>.</li>
        <li><strong>iPhone reminders:</strong> Add FitnessTrackr to your Home Screen in Safari → open it → <strong>Settings → Meal reminders → Enable on this phone</strong>.</li>
      </ul>
      <p><a href="/">Open FitnessTrackr</a> · <a href="/connect">Connect</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></p>
    </main>
  );
}
