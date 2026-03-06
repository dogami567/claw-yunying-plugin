import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createDeviceWorkerManager } from "../src/device-worker/index.js";

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-worker-"));

try {
  const manager = createDeviceWorkerManager({ rootDir });

  const first = await manager.dispatchJob({
    deviceId: "device-a",
    sessionKey: "agent:device-a",
    platform: "xiaohongshu",
    skillId: "xiaohongshu-daily-operations",
    goal: "Run xiaohongshu routine",
    execute: async ({ signal }) => {
      await delay(40, undefined, { signal });
      return { result: "done-a" };
    },
  });

  let secondBlocked = false;
  try {
    await manager.dispatchJob({
      deviceId: "device-a",
      sessionKey: "agent:device-a",
      platform: "xiaohongshu",
      skillId: "another-skill",
      goal: "Should be blocked",
      execute: async () => ({ result: "unexpected" }),
    });
  } catch (error) {
    secondBlocked = String(error).includes("already active");
  }

  const parallel = await manager.dispatchJob({
    deviceId: "device-b",
    sessionKey: "agent:device-b",
    platform: "dianping",
    skillId: "dianping-daily-operations",
    goal: "Run dianping routine",
    execute: async ({ signal }) => {
      await delay(20, undefined, { signal });
      return { result: "done-b" };
    },
  });

  if (!secondBlocked) {
    throw new Error("Same-device concurrency guard did not block the second job");
  }

  await Promise.all([
    manager.waitForJob({ deviceId: "device-a", jobId: first.jobId }),
    manager.waitForJob({ deviceId: "device-b", jobId: parallel.jobId }),
  ]);

  const idleA = await manager.getWorkerStatus({ deviceId: "device-a" });
  const idleB = await manager.getWorkerStatus({ deviceId: "device-b" });

  if (idleA.state !== "idle" || idleB.state !== "idle") {
    throw new Error("Workers did not return to idle state");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        firstJob: first.jobId,
        parallelJob: parallel.jobId,
        secondBlocked,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
