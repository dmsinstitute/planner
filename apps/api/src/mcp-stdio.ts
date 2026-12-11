#!/usr/bin/env node
/**
 * Stdio MCP server for DMS Planner — wraps HTTP /api/mcp/*.
 *
 * Requires API running: npm run dev:api
 * Cursor: .cursor/mcp.json → `dms-planner`
 */
import { createInterface } from "node:readline";
import {
  MCP_PROMPTS,
  MCP_TOOLS,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  promptMessages,
} from "./mcp-tools.js";

const API = process.env.DMS_API_URL ?? "http://localhost:8787";
/** Preferred: a personal API token from Settings → API tokens. */
const API_TOKEN = process.env.DMS_API_TOKEN;
/** Development only (API started with DMS_DEV_AUTH=1). */
const USER_ID = process.env.DMS_USER_ID ?? "user_dev_local";

type JsonRpc = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

function reply(msg: JsonRpc) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

async function api(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  if (API_TOKEN) headers.set("Authorization", `Bearer ${API_TOKEN}`);
  else headers.set("X-User-Id", USER_ID);
  const res = await fetch(`${API}${path}`, { ...init, headers });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || res.statusText);
  }
  return res.json();
}

function toolListPayload() {
  return {
    tools: MCP_TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      ...(t.annotations ? { annotations: t.annotations } : {}),
    })),
  };
}

async function handle(msg: JsonRpc): Promise<JsonRpc | null> {
  if (msg.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: {},
          prompts: {},
          resources: {},
        },
        serverInfo: {
          name: SERVER_NAME,
          version: "0.2.0",
        },
        // Clients that support it inject this into the model context.
        instructions: SERVER_INSTRUCTIONS,
      },
    };
  }
  if (
    msg.method === "notifications/initialized" ||
    msg.method === "notifications/cancelled"
  ) {
    return null;
  }
  if (msg.method === "ping") {
    return { jsonrpc: "2.0", id: msg.id, result: {} };
  }

  if (msg.method === "tools/list") {
    try {
      const data = (await api("/api/mcp/tools")) as { tools: typeof MCP_TOOLS };
      if (Array.isArray(data.tools) && data.tools.length) {
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            tools: data.tools.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              ...((t as { annotations?: unknown }).annotations
                ? {
                    annotations: (t as { annotations?: unknown }).annotations,
                  }
                : {}),
            })),
          },
        };
      }
    } catch {
      /* bundled fallback */
    }
    return { jsonrpc: "2.0", id: msg.id, result: toolListPayload() };
  }

  if (msg.method === "tools/call") {
    const name = String(msg.params?.name ?? "");
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;

    if (name === "get_planner_instructions") {
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          content: [{ type: "text", text: SERVER_INSTRUCTIONS }],
        },
      };
    }

    try {
      const data = await api("/api/mcp/call", {
        method: "POST",
        body: JSON.stringify({ tool: name, arguments: args }),
      });
      const text = JSON.stringify(data, null, 2);
      const nudge =
        name === "create_task"
          ? `\n\n(Task persisted in DMS Planner. Confirm id+title to the user.)`
          : "";
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          content: [{ type: "text", text: text + nudge }],
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const hint =
        message.includes("fetch failed") || message.includes("ECONNREFUSED")
          ? `${message}\n\nFix: start the API with \`npm run dev:api\` in the Planner repo, then retry the same tool.`
          : message;
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          content: [{ type: "text", text: hint }],
          isError: true,
        },
      };
    }
  }

  if (msg.method === "prompts/list") {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: { prompts: MCP_PROMPTS },
    };
  }

  if (msg.method === "prompts/get") {
    const name = String(msg.params?.name ?? "");
    const args = (msg.params?.arguments ?? {}) as Record<string, string>;
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        description:
          MCP_PROMPTS.find((p) => p.name === name)?.description ?? name,
        messages: promptMessages(name, args),
      },
    };
  }

  if (msg.method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        resources: [
          {
            uri: "dms://instructions",
            name: "DMS Planner agent rules",
            description:
              "Mandatory rules: when to call create_task / list_tasks / schedule_task",
            mimeType: "text/plain",
          },
        ],
      },
    };
  }

  if (msg.method === "resources/read") {
    const uri = String(msg.params?.uri ?? "");
    if (uri === "dms://instructions") {
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          contents: [
            {
              uri,
              mimeType: "text/plain",
              text: SERVER_INSTRUCTIONS,
            },
          ],
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: -32002, message: `Unknown resource: ${uri}` },
    };
  }

  return {
    jsonrpc: "2.0",
    id: msg.id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

const rl = createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg: JsonRpc;
  try {
    msg = JSON.parse(line) as JsonRpc;
  } catch {
    return;
  }
  void handle(msg)
    .then((res) => {
      if (res) reply(res);
    })
    .catch((err) => {
      if (msg.id !== undefined && msg.id !== null) {
        reply({
          jsonrpc: "2.0",
          id: msg.id,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : String(err),
          },
        });
      }
    });
});
