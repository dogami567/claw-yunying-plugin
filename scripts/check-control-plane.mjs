import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createControlPlaneService } from "../src/control-plane/index.js";
import { createDeviceWorkerManager } from "../src/device-worker/index.js";

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-control-"));

try {
  const workerManager = createDeviceWorkerManager({ rootDir });
  const service = createControlPlaneService({ rootDir, workerManager });

  await service.registerDevice({
    deviceId: "phone-1",
    sessionKey: "agent:phone-1",
    platform: "xiaohongshu",
  });

  const start = await service.startOperation({
    deviceId: "phone-1",
    skillId: "xiaohongshu-daily-operations",
    goal: "Run xiaohongshu routine",
    execute: async ({ signal }) => {
      await delay(30, undefined, { signal });
      return { result: "ok" };
    },
  });

  if (!start.jobId || start.status !== "accepted" || start.deviceId !== "phone-1") {
    throw new Error("Control plane did not return the expected start payload");
  }

  const current = await service.getCurrentTask({ deviceId: "phone-1" });
  if (current.deviceId !== "phone-1" || !current.activeJobId) {
    throw new Error("Control plane did not expose the current device task");
  }

  await workerManager.waitForJob({ deviceId: "phone-1", jobId: start.jobId });

  const logs = await service.getJobLogs({ jobId: start.jobId, limit: 10 });
  if (!Array.isArray(logs.events) || logs.events.length === 0) {
    throw new Error("Control plane did not return job logs");
  }

  let missingDeviceErrored = false;
  try {
    await service.startOperation({
      deviceId: "missing-phone",
      skillId: "xiaohongshu-daily-operations",
      goal: "should fail",
      execute: async () => ({ result: "unexpected" }),
    });
  } catch (error) {
    missingDeviceErrored = String(error).includes("Unknown device");
  }

  if (!missingDeviceErrored) {
    throw new Error("Missing device did not raise a clear routing error");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        jobId: start.jobId,
        logCount: logs.events.length,
        missingDeviceErrored,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
