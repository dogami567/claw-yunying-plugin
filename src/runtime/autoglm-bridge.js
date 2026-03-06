function trimTrailingSlash(value) {
  return value.replace(/\/+$/, "");
}

function joinUrl(baseUrl, route) {
  return `${trimTrailingSlash(baseUrl)}${route.startsWith("/") ? route : `/${route}`}`;
}

async function readJson(response) {
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

function createRuntimeBridgeError(code, message, extras = {}) {
  const error = new Error(message);
  error.name = "RuntimeBridgeError";
  error.code = code;
  Object.assign(error, extras);
  return error;
}

function createTimeoutController(timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return {
      signal: undefined,
      cleanup() {},
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(
      createRuntimeBridgeError(
        "RUNTIME_TIMEOUT",
        `Runtime stage timed out after ${timeoutMs}ms`,
        { timeoutMs },
      ),
    );
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timeoutId);
    },
  };
}

function parseSseBlocks(chunkBuffer) {
  const blocks = [];
  let buffer = chunkBuffer;
  let idx = buffer.indexOf("\n\n");
  while (idx !== -1) {
    blocks.push(buffer.slice(0, idx));
    buffer = buffer.slice(idx + 2);
    idx = buffer.indexOf("\n\n");
  }
  return { blocks, buffer };
}

function parseSseEvent(block) {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n")
    .trim();
  if (!data || data === "[DONE]") {
    return null;
  }
  return JSON.parse(data);
}

function normalizeBridgeError(error, timeoutSignal) {
  if (typeof error?.code === "string" && error.code.startsWith("RUNTIME_")) {
    return error;
  }

  const timeoutReason = timeoutSignal?.aborted ? timeoutSignal.reason : null;
  if (typeof timeoutReason?.code === "string" && timeoutReason.code.startsWith("RUNTIME_")) {
    return timeoutReason;
  }

  if (error?.name === "AbortError") {
    return createRuntimeBridgeError("RUNTIME_ABORTED", "Runtime request was aborted", {
      cause: error,
    });
  }

  return createRuntimeBridgeError(
    "RUNTIME_REQUEST_FAILED",
    error instanceof Error ? error.message : String(error),
    { cause: error },
  );
}

export class AutoGlmRuntimeBridge {
  constructor(opts) {
    this.apiUrl = trimTrailingSlash(opts.apiUrl);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.activeRunsByJobId = new Map();
    this.activeRunsByDeviceId = new Map();
  }

  rememberRun(request, runId) {
    const metadata = {
      runId,
      deviceId: request.deviceId ?? null,
      jobId: request.jobId ?? null,
    };

    if (request.jobId) {
      this.activeRunsByJobId.set(request.jobId, metadata);
    }

    if (request.deviceId) {
      this.activeRunsByDeviceId.set(request.deviceId, metadata);
    }
  }

  forgetRun(request, runId) {
    if (request.jobId) {
      const existing = this.activeRunsByJobId.get(request.jobId);
      if (!existing || existing.runId === runId) {
        this.activeRunsByJobId.delete(request.jobId);
      }
    }

    if (request.deviceId) {
      const existing = this.activeRunsByDeviceId.get(request.deviceId);
      if (!existing || existing.runId === runId) {
        this.activeRunsByDeviceId.delete(request.deviceId);
      }
    }
  }

  resolveRunId({ runId, jobId, deviceId }) {
    if (runId) {
      return runId;
    }

    if (jobId) {
      return this.activeRunsByJobId.get(jobId)?.runId ?? null;
    }

    if (deviceId) {
      return this.activeRunsByDeviceId.get(deviceId)?.runId ?? null;
    }

    return null;
  }

  async runStage(request, opts = {}) {
    const timeout = createTimeoutController(request.timeoutMs);
    let runId = null;

    try {
      const response = await this.fetchImpl(joinUrl(this.apiUrl, "/run"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: timeout.signal,
        body: JSON.stringify({
          task: request.task,
          goal: request.goal,
          device_id: request.deviceId,
          device_type: request.deviceType,
          mode: request.mode,
          max_steps: request.maxSteps,
          base_url: request.baseUrl,
          model: request.model,
          api_key: request.apiKey,
        }),
      });

      if (!response.ok) {
        throw createRuntimeBridgeError(
          "RUNTIME_HTTP_ERROR",
          `Runtime run request failed with status ${response.status}`,
          { status: response.status },
        );
      }

      const created = await readJson(response);
      runId = created.run_id;
      if (runId) {
        this.rememberRun(request, runId);
      }
      const events = [];

      if (request.waitForCompletion !== true || !runId) {
        return { runId, status: "accepted", events };
      }

      const streamResponse = await this.fetchImpl(
        joinUrl(this.apiUrl, `/run/stream?run_id=${encodeURIComponent(runId)}`),
        { signal: timeout.signal },
      );
      if (!streamResponse.ok || !streamResponse.body) {
        throw createRuntimeBridgeError(
          "RUNTIME_STREAM_FAILED",
          `Runtime stream failed with status ${streamResponse.status}`,
          { status: streamResponse.status, runId },
        );
      }

      const reader = streamResponse.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        const parsed = parseSseBlocks(buffer);
        buffer = parsed.buffer;
        for (const block of parsed.blocks) {
          const event = parseSseEvent(block);
          if (!event) continue;
          events.push(event);
          await opts.onEvent?.(event);
        }
      }

      buffer += decoder.decode().replace(/\r\n/g, "\n");
      if (buffer.trim()) {
        const event = parseSseEvent(buffer);
        if (event) {
          events.push(event);
          await opts.onEvent?.(event);
        }
      }

      const finalEvent = [...events].reverse().find((event) => event?.type === "end" || event?.type === "error");
      return {
        runId,
        status:
          finalEvent?.type === "error"
            ? "failed"
            : typeof finalEvent?.message === "string" &&
                finalEvent.message.trim().toLowerCase() === "stopped"
              ? "stopped"
              : "completed",
        message: finalEvent?.message,
        finalEvent: finalEvent ?? null,
        events,
      };
    } catch (error) {
      const normalizedError = normalizeBridgeError(error, timeout.signal);
      if (normalizedError.code === "RUNTIME_TIMEOUT" && runId) {
        try {
          await this.stop({ runId, jobId: request.jobId, deviceId: request.deviceId, reason: "timeout" });
        } catch {
        }
      }
      throw normalizedError;
    } finally {
      this.forgetRun(request, runId);
      timeout.cleanup();
    }
  }

  async stop({ runId, jobId, deviceId, reason }) {
    const resolvedRunId = this.resolveRunId({ runId, jobId, deviceId });
    if (!resolvedRunId) {
      return {
        ok: true,
        stopped: false,
        reason: "missing_run_id",
      };
    }

    const response = await this.fetchImpl(joinUrl(this.apiUrl, "/run/stop"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        run_id: resolvedRunId,
        ...(reason ? { reason } : {}),
      }),
    });
    if (!response.ok) {
      throw createRuntimeBridgeError(
        "RUNTIME_STOP_FAILED",
        `Runtime stop failed with status ${response.status}`,
        { status: response.status },
      );
    }
    return await readJson(response);
  }
}

export function createAutoglmRuntimeBridge(opts) {
  return new AutoGlmRuntimeBridge(opts);
}
