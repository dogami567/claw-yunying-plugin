import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createControlPlaneService } from "../src/control-plane/index.js";
import { createDeviceWorkerManager } from "../src/device-worker/index.js";
import { readJob } from "../src/jobs/index.js";

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-replace-"));

try {
  const workerManager = createDeviceWorkerManager({ rootDir });
  const service = createControlPlaneService({ rootDir, workerManager });

  await service.registerDevice({
    deviceId: "phone-1",
    sessionKey: "agent:phone-1",
    platform: "xiaohongshu",
  });

  const first = await service.startOperation({
    deviceId: "phone-1",
    skillId: "xiaohongshu-daily-operations",
    goal: "old goal",
    execute: async ({ signal }) => {
      await delay(120, undefined, { signal });
      return { result: "old" };
    },
  });

  await delay(20);

  const replacement = await service.replaceOperation({
    deviceId: "phone-1",
    skillId: "dianping-daily-operations",
    goal: "new goal",
    execute: async ({ signal }) => {
      await delay(20, undefined, { signal });
      return { result: "new" };
    },
  });

  await workerManager.waitForJob({ deviceId: "phone-1", jobId: replacement.jobId });

  const firstJob = await readJob({ rootDir, jobId: first.jobId });
  const replacementJob = await readJob({ rootDir, jobId: replacement.jobId });

  if (firstJob?.status !== "interrupted" || firstJob?.interruptedBy !== replacement.jobId) {
    throw new Error("First job was not marked interrupted/replaced");
  }

  if (replacementJob?.status !== "completed") {
    throw new Error("Replacement job did not complete");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        interruptedJob: first.jobId,
        replacementJob: replacement.jobId,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
