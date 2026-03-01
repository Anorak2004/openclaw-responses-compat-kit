import http from "node:http";
import { Readable } from "node:stream";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";

function trimSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

function joinPath(a, b) {
  const left = String(a || "").replace(/\/+$/, "");
  const right = String(b || "").replace(/^\/+/, "");
  if (!left) return `/${right}`;
  if (!right) return left;
  return `${left}/${right}`;
}

function isResponsesCreateEndpoint(method, pathname) {
  if (String(method || "").toUpperCase() !== "POST") return false;
  const normalized = trimSlash(pathname);
  return normalized.endsWith("/responses");
}

function sanitizeInputItems(input, options) {
  if (!Array.isArray(input)) return input;

  const stripIds = options.stripIds !== false;
  const dropItemReferences = options.dropItemReferences === true;

  const out = [];
  for (const item of input) {
    if (!item || typeof item !== "object") {
      out.push(item);
      continue;
    }

    const next = { ...item };

    if (dropItemReferences && next.type === "item_reference") {
      continue;
    }

    if (stripIds) {
      if (next.type === "reasoning" && typeof next.id === "string") {
        delete next.id;
      }
      if (next.type === "function_call" && typeof next.id === "string") {
        delete next.id;
      }
    }

    out.push(next);
  }

  return out;
}

function safeJsonParse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function normalizeHeaders(incomingHeaders) {
  const out = {};
  for (const [key, value] of Object.entries(incomingHeaders || {})) {
    if (value == null) continue;
    const lowered = key.toLowerCase();
    if (
      lowered === "host" ||
      lowered === "content-length" ||
      lowered === "connection" ||
      lowered === "transfer-encoding"
    ) {
      continue;
    }
    out[key] = Array.isArray(value) ? value.join(",") : String(value);
  }
  return out;
}

function buildUpstreamUrl(reqUrl, upstreamBaseUrl) {
  const upstreamBase = new URL(upstreamBaseUrl);
  const incoming = new URL(reqUrl || "/", "http://127.0.0.1");

  const upstreamBasePath = trimSlash(upstreamBase.pathname);
  const incomingPath = incoming.pathname;

  let forwardPath;
  if (upstreamBasePath && (incomingPath === upstreamBasePath || incomingPath.startsWith(`${upstreamBasePath}/`))) {
    forwardPath = incomingPath;
  } else {
    forwardPath = joinPath(upstreamBasePath, incomingPath);
  }

  return new URL(`${forwardPath}${incoming.search}`, upstreamBase.origin);
}

function resolvePluginConfig(pluginConfig) {
  const cfg = pluginConfig && typeof pluginConfig === "object" ? pluginConfig : {};
  const listenHost = typeof cfg.listenHost === "string" && cfg.listenHost.trim() ? cfg.listenHost.trim() : "127.0.0.1";
  const listenPort = Number.isInteger(cfg.listenPort) && cfg.listenPort > 0 ? cfg.listenPort : 18796;
  const upstreamBaseUrl = typeof cfg.upstreamBaseUrl === "string" && cfg.upstreamBaseUrl.trim() ? cfg.upstreamBaseUrl.trim() : "";

  return {
    listenHost,
    listenPort,
    upstreamBaseUrl,
    forceStore: cfg.forceStore !== false,
    stripIds: cfg.stripIds !== false,
    dropItemReferences: cfg.dropItemReferences === true,
    debugLog: cfg.debugLog === true,
  };
}

function createServer(config, logger) {
  if (!config.upstreamBaseUrl) {
    throw new Error("responses-compat: missing plugins.entries.responses-compat.config.upstreamBaseUrl");
  }

  return http.createServer(async (req, res) => {
    try {
      const upstreamUrl = buildUpstreamUrl(req.url || "/", config.upstreamBaseUrl);
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      let body = Buffer.concat(chunks);

      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      const isResponsesCreate = isResponsesCreateEndpoint(req.method, pathname);

      if (isResponsesCreate && body.length > 0) {
        const parsed = safeJsonParse(body.toString("utf8"));
        if (parsed.ok && parsed.value && typeof parsed.value === "object") {
          const payload = { ...parsed.value };

          if (config.forceStore) {
            payload.store = true;
          }

          payload.input = sanitizeInputItems(payload.input, {
            stripIds: config.stripIds,
            dropItemReferences: config.dropItemReferences,
          });

          body = Buffer.from(JSON.stringify(payload));
        }
      }

      const headers = normalizeHeaders(req.headers);
      const upstreamResp = await fetch(upstreamUrl, {
        method: req.method,
        headers,
        body: body.length > 0 ? body : undefined,
        redirect: "manual",
      });

      res.statusCode = upstreamResp.status;
      for (const [key, value] of upstreamResp.headers.entries()) {
        if (key.toLowerCase() === "transfer-encoding") continue;
        res.setHeader(key, value);
      }

      if (config.debugLog) {
        logger.info(
          `[responses-compat] ${req.method} ${pathname} -> ${upstreamUrl.pathname} status=${upstreamResp.status}`
        );
      }

      if (!upstreamResp.body) {
        res.end();
        return;
      }

      Readable.fromWeb(upstreamResp.body).pipe(res);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logger.error(`[responses-compat] proxy error: ${msg}`);
      res.statusCode = 502;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: { message: `responses-compat proxy failed: ${msg}` } }));
    }
  });
}

const plugin = {
  id: "responses-compat",
  name: "Responses Compat Proxy",
  description: "Proxy OpenAI Responses requests and enforce compatibility for third-party relays",
  configSchema: emptyPluginConfigSchema(),
  register(api) {
    let httpServer = null;

    api.registerService({
      id: "responses-compat-proxy",
      start(ctx) {
        const cfg = resolvePluginConfig(api.pluginConfig || {});

        if (!cfg.upstreamBaseUrl) {
          ctx.logger.warn("[responses-compat] disabled: upstreamBaseUrl not configured");
          return;
        }

        if (httpServer) {
          httpServer.close();
          httpServer = null;
        }

        httpServer = createServer(cfg, ctx.logger);
        httpServer.listen(cfg.listenPort, cfg.listenHost, () => {
          ctx.logger.info(
            `[responses-compat] listening on http://${cfg.listenHost}:${cfg.listenPort}, upstream=${cfg.upstreamBaseUrl}`
          );
        });
      },
      stop(ctx) {
        if (httpServer) {
          httpServer.close();
          httpServer = null;
          ctx.logger.info("[responses-compat] stopped");
        }
      },
    });
  },
};

export default plugin;
