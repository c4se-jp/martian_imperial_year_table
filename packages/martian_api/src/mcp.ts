import { StreamableHTTPTransport } from "@hono/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Hono } from "hono";
import { z } from "zod";
import mcpManifest from "./mcp-manifest.json" with { type: "json" };
import {
  buildCurrentImperialDateTimeResponse,
  buildGregorianToImperialResponse,
  buildImperialToGregorianResponse,
  validateTimezone,
} from "./datetime-conversion.js";

type ToolMode = "convert_gregorian_to_imperial" | "get_current_imperial" | "convert_imperial_to_gregorian";

type ManifestField = {
  type: "string";
  pattern?: string;
  patternMessage?: string;
  description?: string;
  default?: string;
};

type ManifestTool = {
  name: string;
  mode: ToolMode;
  title: string;
  description: string;
  readOnlyHint?: boolean;
  inputSchema: Record<string, ManifestField>;
  meta?: {
    invoking?: string;
    invoked?: string;
  };
};

type ToolResult = {
  error?: string;
  mode: ToolMode;
  request: Record<string, unknown>;
  response?: Record<string, unknown>;
};

const imperialDateTimeBodySchema = {
  year: z.number(),
  month: z.number(),
  day: z.number(),
  hour: z.number(),
  minute: z.number(),
  second: z.number(),
  timezone: z.string(),
};

function buildResponseSchema(mode: ToolMode) {
  if (mode === "convert_gregorian_to_imperial") {
    return z.object({
      imperialDateTime: z.object(imperialDateTimeBodySchema),
      imperialDateTimeFormatted: z.string(),
    });
  }

  if (mode === "get_current_imperial") {
    return z.object({
      gregorianDateTime: z.string(),
      imperialDateTime: z.object(imperialDateTimeBodySchema),
      imperialDateTimeFormatted: z.string(),
    });
  }

  return z.object({
    gregorianDateTime: z.string(),
  });
}

function buildOutputSchema(mode: ToolMode) {
  return {
    mode: z.literal(mode),
    request: z.record(z.string(), z.unknown()),
    response: buildResponseSchema(mode).optional(),
    error: z.string().optional(),
  };
}

function errorResult(message: string, mode: ToolMode, request: Record<string, unknown>) {
  const structuredContent: ToolResult = {
    mode,
    request,
    error: message,
  };
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
    structuredContent,
  };
}

function successResult(mode: ToolMode, request: Record<string, unknown>, response: Record<string, unknown>) {
  const structuredContent: ToolResult = {
    mode,
    request,
    response,
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(response) }],
    structuredContent,
  };
}

function createStringSchema(field: ManifestField) {
  let schema = z.string();
  if (field.pattern) {
    schema = schema.regex(new RegExp(field.pattern), field.patternMessage ?? "Invalid format");
  }
  if (field.description) {
    schema = schema.describe(field.description);
  }
  if (field.default !== undefined) {
    return schema.default(field.default);
  }
  return schema;
}

function buildInputSchema(shape: ManifestTool["inputSchema"]) {
  return Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, createStringSchema(field)]));
}

function buildToolMeta(tool: ManifestTool) {
  return {
    ...(tool.meta?.invoked ? { "openai/toolInvocation/invoked": tool.meta.invoked } : {}),
    ...(tool.meta?.invoking ? { "openai/toolInvocation/invoking": tool.meta.invoking } : {}),
  };
}

async function handleToolCall(
  mode: ToolMode,
  args: Record<string, string>,
): Promise<{
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  structuredContent: ToolResult;
}> {
  if (mode === "convert_gregorian_to_imperial") {
    const request = {
      gregorianDateTime: args.gregorianDateTime,
      imperialTimezone: args.imperialTimezone,
    };
    const validationError = validateTimezone(args.imperialTimezone);
    if (validationError) {
      return errorResult(validationError, mode, request);
    }

    try {
      const response = buildGregorianToImperialResponse(args.gregorianDateTime, args.imperialTimezone) as Record<
        string,
        unknown
      >;
      return successResult(mode, request, response);
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === "Invalid gregorianDateTime" || error.message === "Invalid gregorianDateTime format")
      ) {
        return errorResult(error.message, mode, request);
      }
      return errorResult("Internal server error", mode, request);
    }
  }

  if (mode === "get_current_imperial") {
    const request = { timezone: args.timezone };
    const validationError = validateTimezone(args.timezone);
    if (validationError) {
      return errorResult(validationError, mode, request);
    }

    try {
      const response = buildCurrentImperialDateTimeResponse(new Date(), args.timezone) as Record<string, unknown>;
      return successResult(mode, request, response);
    } catch {
      return errorResult("Internal server error", mode, request);
    }
  }

  const request = {
    imperialDateTimeFormatted: args.imperialDateTimeFormatted,
    gregorianTimezone: args.gregorianTimezone,
  };
  const validationError = validateTimezone(args.gregorianTimezone);
  if (validationError) {
    return errorResult(validationError, mode, request);
  }

  try {
    const response = buildImperialToGregorianResponse(args.imperialDateTimeFormatted, args.gregorianTimezone) as Record<
      string,
      unknown
    >;
    return successResult(mode, request, response);
  } catch (error) {
    if (error instanceof Error && error.message === "Invalid imperialDateTimeFormatted") {
      return errorResult(error.message, mode, request);
    }
    return errorResult("Internal server error", mode, request);
  }
}

function createMcpServer(): McpServer {
  const server = new McpServer({
    name: mcpManifest.server.name,
    title: mcpManifest.server.title,
    description: mcpManifest.server.description,
    version: mcpManifest.server.version,
    websiteUrl: mcpManifest.server.websiteUrl,
  });

  for (const tool of mcpManifest.tools as unknown as ManifestTool[]) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: { readOnlyHint: tool.readOnlyHint === true },
        inputSchema: buildInputSchema(tool.inputSchema),
        outputSchema: buildOutputSchema(tool.mode),
        _meta: buildToolMeta(tool),
      },
      async (args: Record<string, string>) => handleToolCall(tool.mode, args),
    );
  }

  return server;
}

export function registerMcpRoute(app: Hono): void {
  app.all("/mcp", async (c) => {
    const server = createMcpServer();
    const transport = new StreamableHTTPTransport({
      strictAcceptHeader: false,
    });
    await server.connect(transport);
    return transport.handleRequest(c);
  });
}
