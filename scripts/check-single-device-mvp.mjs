import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { readJob, readStageRuns } from "../src/jobs/index.js";
import { createAutoglmRuntimeBridge } from "../src/runtime/index.js";
import { createSingleDeviceOperationsMvpService } from "../src/mvp/index.js";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function parseField(task, label) {
  const match = task.match(new RegExp(`${label}：([^\\n]+)`));
  return match?.[1]?.trim() ?? "";
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

async function startRuntimeServer() {
  const runs = new Map();
  let runCounter = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readRequestBody(req);
      const runId = `run-${++runCounter}`;
      runs.set(runId, {
        runId,
        goal: body.goal ?? "",
        stageId: parseField(body.task ?? "", "阶段ID"),
        stopped: false,
        resolveStop: null,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, run_id: runId }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/run/stream") {
      const runId = url.searchParams.get("run_id");
      const run = runId ? runs.get(runId) : null;
      if (!run) {
        res.writeHead(404);
        res.end();
        return;
      }

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      const sendEvent = async (event) => {
        await delay(25);
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      };

      await sendEvent({ type: "start", ts: new Date().toISOString(), run_id: run.runId });
      await sendEvent({
        type: "log",
        ts: new Date().toISOString(),
        level: "info",
        message: `${run.stageId || "unknown"} running`,
      });

      if (run.goal.includes("slow-switch") && run.stageId === "open-app") {
        await new Promise((resolve) => {
          run.resolveStop = resolve;
          req.on("close", resolve);
        });
        if (run.stopped) {
          await sendEvent({
            type: "end",
            ts: new Date().toISOString(),
            message: "stopped",
          });
        }
        res.end();
        return;
      }

      await sendEvent({
        type: "step",
        ts: new Date().toISOString(),
        step: 0,
        action: { action: "Tap", stageId: run.stageId },
      });
      await sendEvent({
        type: "end",
        ts: new Date().toISOString(),
        message: "done",
      });
      res.end();
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/run/stop") {
      const body = await readRequestBody(req);
      const run = runs.get(body.run_id);
      if (run) {
        run.stopped = true;
        run.resolveStop?.();
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, stopped: Boolean(run) }));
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
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-mvp-"));
const runtimeServer = await startRuntimeServer();

try {
  const service = createSingleDeviceOperationsMvpService({
    rootDir,
    skillDirectory: path.resolve(process.cwd(), "examples", "skills"),
    runtimeBridge: createAutoglmRuntimeBridge({
      apiUrl: runtimeServer.apiUrl,
    }),
    runtimeDefaults: {
      deviceType: "adb",
      waitForCompletion: true,
      timeoutMs: 1000,
    },
  });

  await service.loadSkillDirectory();
  await service.registerDevice({
    deviceId: "device-1",
    sessionKey: "phone-1",
    platform: "xiaohongshu",
  });

  const started = await service.handleFrontMessage({
    deviceId: "device-1",
    message: "根据小红书运营 Skill，帮我进行今天的小红书运营",
  });
  await delay(30);
  const busyStatus = await service.handleFrontMessage({
    deviceId: "device-1",
    message: "查看当前状态",
  });
  const finished = await service.waitForJob({
    deviceId: "device-1",
    jobId: started.jobId,
  });
  const finishedLogs = await service.getJobLogs({
    jobId: started.jobId,
    limit: 80,
  });
  const finishedStages = await readStageRuns({
    rootDir,
    jobId: started.jobId,
  });

  assert(started.intent === "start", "Front message should start a job");
  assert(busyStatus.state === "busy", "Status query should observe busy device during execution");
  assert(finished?.status === "completed", "Single-device MVP should complete the first job");
  assert(finishedStages.length === 3, "Single-device MVP should persist all stage runs");
  assert(
    finishedLogs.events.some((event) => event.type === "planner.stage_completed"),
    "Completed job should expose planner.stage_completed logs",
  );

  const slowStarted = await service.handleFrontMessage({
    deviceId: "device-1",
    message: "根据小红书运营 Skill，帮我进行 slow-switch 小红书运营",
  });
  await delay(60);
  const replacement = await service.handleFrontMessage({
    deviceId: "device-1",
    message: "手机1现在不要运行小红书了，改成晚上互动任务",
  });
  const replacedJob = await readJob({
    rootDir,
    jobId: slowStarted.jobId,
  });
  const replacementFinished = await service.waitForJob({
    deviceId: "device-1",
    jobId: replacement.jobId,
  });
  const replacedLogs = await service.getJobLogs({
    jobId: slowStarted.jobId,
    limit: 80,
  });

  assert(replacement.intent === "replace", "Replace command should trigger replacement flow");
  assert(
    replacedJob?.status === "interrupted",
    "Interrupted job should be marked as interrupted after replacement",
  );
  assert(
    replacementFinished?.status === "completed",
    "Replacement job should complete after interrupt-and-replace",
  );
  assert(
    replacedLogs.events.some((event) => event.type === "job.replaced"),
    "Interrupted job should keep replacement evidence in logs",
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        startedJobId: started.jobId,
        replacementJobId: replacement.jobId,
        completedStages: finishedStages.length,
        busyState: busyStatus.state,
        interruptedStatus: replacedJob?.status ?? null,
      },
      null,
      2,
    ),
  );
} finally {
  await runtimeServer.close();
  await rm(rootDir, { recursive: true, force: true });
}
