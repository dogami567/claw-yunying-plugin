import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";

import {
  appendJobEvent,
  createJob,
  readDeviceBrain,
  readJobEvents,
  readStageRuns,
  upsertDeviceBrain,
  writeStageRun,
} from "../src/jobs/index.js";

const rootDir = await mkdtemp(path.join(os.tmpdir(), "claw-yunying-store-"));

try {
  const brain = await upsertDeviceBrain({
    rootDir,
    deviceId: "device-1",
    sessionKey: "agent:phone-1",
    platform: "xiaohongshu",
    state: "idle",
  });

  const job = await createJob({
    rootDir,
    deviceId: "device-1",
    skillId: "xiaohongshu-daily-operations",
    platform: "xiaohongshu",
    goal: "完成当日基础运营动作",
  });

  await writeStageRun({
    rootDir,
    jobId: job.jobId,
    stageId: "browse-and-search",
    name: "浏览并搜索",
    status: "queued",
    input: { keywords: ["护肤"] },
    expectedOutcome: "进入一条搜索结果内容",
  });

  await appendJobEvent({
    rootDir,
    jobId: job.jobId,
    type: "job.created",
    payload: { deviceId: "device-1" },
  });

  const loadedBrain = await readDeviceBrain({ rootDir, deviceId: "device-1" });
  const stageRuns = await readStageRuns({ rootDir, jobId: job.jobId });
  const events = await readJobEvents({ rootDir, jobId: job.jobId });

  if (loadedBrain?.deviceId !== "device-1") {
    throw new Error("Device brain was not persisted");
  }

  if (stageRuns.length !== 1 || events.length !== 1) {
    throw new Error("Stage runs or events were not persisted correctly");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        rootDir,
        brainId: loadedBrain.deviceId,
        jobId: job.jobId,
        stageRuns: stageRuns.length,
        events: events.length,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(rootDir, { recursive: true, force: true });
}
