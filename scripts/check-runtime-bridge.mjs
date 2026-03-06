import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createJob, readJobEvents } from "../src/jobs/index.js";
import { createAutoglmRuntimeBridge, runRuntimeStage } from "../src/runtime/index.js";

async function startRuntimeServer(scenarios) {
  const stopCalls = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readRequestBody(req);
      const scenario = scenarios.get(body.task);
      if (!scenario) {
        res.writeHead(404);
        res.end();
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, run_id: scenario.runId }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/run/stream") {
      const runId = url.searchParams.get("run_id");
      const scenario = [...scenarios.values()].find((item) => item.runId === runId);
      if (!scenario) {
        res.writeHead(404);
        res.end();
        return;
      }

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      if (scenario.hangBeforeEvents === true) {
        req.on("close", () => {
          res.end();
        });
        return;
      }

      for (const event of scenario.events ?? []) {
        if (scenario.eventDelayMs) {
          await delay(scenario.eventDelayMs);
        }
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/run/stop") {
      const body = await readRequestBody(req);
      stopCalls.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, stopped: true }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    apiUrl: `http://127.0.0.1:${port}/api`,
    stopCalls,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

async function createTempJob(rootDir, goal) {
  return await createJob({
    rootDir,
    deviceId: "device-1",
    skillId: "xiaohongshu-daily-operations",
    platform: "xiaohongshu",
    goal,
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-runtime-"));
const scenarios = new Map([
  [
    "success-case",
    {
      runId: "run-success",
      events: [
        { type: "start", ts: "2026-03-06T10:00:00.000Z", run_id: "run-success" },
        {
          type: "step",
          ts: "2026-03-06T10:00:01.000Z",
          step: 0,
          action: { action: "Launch", app: "XHS" },
        },
        { type: "log", ts: "2026-03-06T10:00:01.500Z", level: "info", message: "scrolling" },
        { type: "end", ts: "2026-03-06T10:00:02.000Z", message: "done" },
      ],
    },
  ],
  [
    "error-case",
    {
      runId: "run-error",
      events: [
        { type: "start", ts: "2026-03-06T10:01:00.000Z", run_id: "run-error" },
        { type: "step", ts: "2026-03-06T10:01:01.000Z", step: 0, action: { action: "Search" } },
        {
          type: "error",
          ts: "2026-03-06T10:01:02.000Z",
          code: "MODEL_ERROR",
          message: "runtime failed",
        },
      ],
    },
  ],
  [
    "stopped-case",
    {
      runId: "run-stopped",
      events: [
        { type: "start", ts: "2026-03-06T10:02:00.000Z", run_id: "run-stopped" },
        { type: "end", ts: "2026-03-06T10:02:02.000Z", message: "stopped" },
      ],
    },
  ],
  [
    "timeout-case",
    {
      runId: "run-timeout",
      hangBeforeEvents: true,
    },
  ],
]);

const server = await startRuntimeServer(scenarios);

try {
  const bridge = createAutoglmRuntimeBridge({ apiUrl: server.apiUrl });

  const successJob = await createTempJob(rootDir, "success");
  const successResult = await runRuntimeStage({
    rootDir,
    jobId: successJob.jobId,
    bridge,
    request: {
      task: "success-case",
      deviceId: "device-1",
      deviceType: "adb",
      waitForCompletion: true,
      timeoutMs: 1000,
    },
  });
  const successEvents = await readJobEvents({ rootDir, jobId: successJob.jobId });
  assert(successResult.status === "completed", "Success case should finish as completed");
  assert(
    successEvents.map((event) => event.type).join(",") ===
      "runtime.start,runtime.step,runtime.log,runtime.end",
    "Success case should persist start/step/log/end events",
  );

  const errorJob = await createTempJob(rootDir, "error");
  let errorCode = null;
  try {
    await runRuntimeStage({
      rootDir,
      jobId: errorJob.jobId,
      bridge,
      request: {
        task: "error-case",
        deviceId: "device-1",
        deviceType: "adb",
        waitForCompletion: true,
        timeoutMs: 1000,
      },
    });
  } catch (error) {
    errorCode = error?.code ?? null;
  }
  const errorEvents = await readJobEvents({ rootDir, jobId: errorJob.jobId });
  assert(errorCode === "RUNTIME_FAILED", "Error case should surface as runtime failure");
  assert(
    errorEvents.some((event) => event.type === "runtime.error" && event.payload?.code === "MODEL_ERROR"),
    "Error case should persist runtime.error payload from stream",
  );

  const stoppedJob = await createTempJob(rootDir, "stopped");
  let stoppedCode = null;
  try {
    await runRuntimeStage({
      rootDir,
      jobId: stoppedJob.jobId,
      bridge,
      request: {
        task: "stopped-case",
        deviceId: "device-1",
        deviceType: "adb",
        waitForCompletion: true,
        timeoutMs: 1000,
      },
    });
  } catch (error) {
    stoppedCode = error?.code ?? null;
  }
  const stoppedEvents = await readJobEvents({ rootDir, jobId: stoppedJob.jobId });
  assert(stoppedCode === "RUNTIME_STOPPED", "Stopped case should surface as stopped");
  assert(
    stoppedEvents.some((event) => event.type === "runtime.end" && event.payload?.message === "stopped"),
    "Stopped case should persist runtime.end event for replay",
  );

  const timeoutJob = await createTempJob(rootDir, "timeout");
  let timeoutCode = null;
  try {
    await runRuntimeStage({
      rootDir,
      jobId: timeoutJob.jobId,
      bridge,
      request: {
        task: "timeout-case",
        deviceId: "device-1",
        deviceType: "adb",
        waitForCompletion: true,
        timeoutMs: 50,
      },
    });
  } catch (error) {
    timeoutCode = error?.code ?? null;
  }
  const timeoutEvents = await readJobEvents({ rootDir, jobId: timeoutJob.jobId });
  assert(timeoutCode === "RUNTIME_TIMEOUT", "Timeout case should surface as runtime timeout");
  assert(
    timeoutEvents.some(
      (event) => event.type === "runtime.error" && event.payload?.code === "RUNTIME_TIMEOUT",
    ),
    "Timeout case should persist runtime.error for diagnostics",
  );
  assert(
    server.stopCalls.some((item) => item.run_id === "run-timeout" && item.reason === "timeout"),
    "Timeout case should request runtime stop",
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        successEvents: successEvents.length,
        errorEvents: errorEvents.length,
        stoppedEvents: stoppedEvents.length,
        timeoutEvents: timeoutEvents.length,
        stopCalls: server.stopCalls.length,
      },
      null,
      2,
    ),
  );
} finally {
  await server.close();
  await rm(rootDir, { recursive: true, force: true });
}
