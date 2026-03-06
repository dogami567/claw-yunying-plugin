import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createSingleDeviceOperationsMvpService } from "../src/mvp/index.js";
import { createAutoglmRuntimeBridge } from "../src/runtime/index.js";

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
  let runCounter = 0;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readRequestBody(req);
      const runId = `run-${++runCounter}`;
      const stageId = parseField(body.task ?? "", "阶段ID");
      const deviceId = body.device_id ?? "unknown-device";

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          run_id: runId,
          stage_id: stageId,
          device_id: deviceId,
        }),
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/run/stream") {
      const runId = url.searchParams.get("run_id") ?? "unknown";
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      const send = async (payload) => {
        await delay(60);
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      await send({ type: "start", ts: new Date().toISOString(), run_id: runId });
      await send({
        type: "step",
        ts: new Date().toISOString(),
        step: 0,
        action: { action: "Observe", runId },
      });
      await send({
        type: "log",
        ts: new Date().toISOString(),
        level: "info",
        message: `parallel:${runId}`,
      });
      await send({ type: "end", ts: new Date().toISOString(), message: "done" });
      res.end();
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/run/stop") {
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
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-fleet-"));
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
      timeoutMs: 1500,
    },
  });

  await service.loadSkillDirectory();
  await service.registerDevice({
    deviceId: "device-1",
    sessionKey: "phone-1",
    platform: "xiaohongshu",
  });
  await service.registerDevice({
    deviceId: "device-2",
    sessionKey: "phone-2",
    platform: "xiaohongshu",
  });

  const [jobOne, jobTwo] = await Promise.all([
    service.handleFrontMessage({
      deviceId: "device-1",
      message: "根据小红书运营 Skill，帮我进行手机1日常运营",
    }),
    service.handleFrontMessage({
      deviceId: "device-2",
      message: "根据小红书运营 Skill，帮我进行手机2评论互动",
    }),
  ]);

  await delay(90);
  const fleet = await service.getFleetOverview({
    deviceIds: ["device-1", "device-2", "device-3"],
    includeLogs: true,
    limit: 40,
  });

  let sameDeviceConflict = false;
  try {
    await service.handleFrontMessage({
      deviceId: "device-1",
      message: "根据小红书运营 Skill，帮我进行手机1第二个任务",
    });
  } catch (error) {
    sameDeviceConflict = String(error?.message ?? error).includes("already active");
  }

  const [doneOne, doneTwo] = await Promise.all([
    service.waitForJob({ deviceId: "device-1", jobId: jobOne.jobId }),
    service.waitForJob({ deviceId: "device-2", jobId: jobTwo.jobId }),
  ]);

  const deviceOneLogs = await service.getDeviceLogs({
    deviceId: "device-1",
    limit: 60,
  });
  const deviceTwoLogs = await service.getDeviceLogs({
    deviceId: "device-2",
    limit: 60,
  });

  const deviceOne = fleet.find((item) => item.deviceId === "device-1");
  const deviceTwo = fleet.find((item) => item.deviceId === "device-2");
  const missingDevice = fleet.find((item) => item.deviceId === "device-3");

  assert(deviceOne?.state === "busy", "Fleet overview should report device-1 as busy during execution");
  assert(deviceTwo?.state === "busy", "Fleet overview should report device-2 as busy during execution");
  assert(missingDevice?.state === "missing", "Fleet overview should surface missing devices");
  assert(sameDeviceConflict, "Same device should still reject a second concurrent job");
  assert(doneOne?.status === "completed", "Device-1 job should complete");
  assert(doneTwo?.status === "completed", "Device-2 job should complete");
  assert(
    deviceOneLogs.latestJobId === jobOne.jobId && deviceTwoLogs.latestJobId === jobTwo.jobId,
    "Per-device log queries should stay isolated by device",
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        deviceOneState: deviceOne?.state ?? null,
        deviceTwoState: deviceTwo?.state ?? null,
        missingDeviceState: missingDevice?.state ?? null,
        deviceOneJobId: jobOne.jobId,
        deviceTwoJobId: jobTwo.jobId,
        sameDeviceConflict,
      },
      null,
      2,
    ),
  );
} finally {
  await runtimeServer.close();
  await rm(rootDir, { recursive: true, force: true });
}
