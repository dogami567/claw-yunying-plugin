import crypto from "node:crypto";

function nowIso() {
  return new Date().toISOString();
}

export function createDeviceBrainRecord(input) {
  const createdAt = input.createdAt ?? nowIso();
  return {
    deviceId: input.deviceId,
    sessionKey: input.sessionKey,
    platform: input.platform ?? "generic",
    activeJobId: input.activeJobId ?? null,
    state: input.state ?? "idle",
    memorySummary: input.memorySummary ?? "",
    createdAt,
    updatedAt: input.updatedAt ?? createdAt,
  };
}

export function createOperationJobRecord(input) {
  const createdAt = input.createdAt ?? nowIso();
  return {
    jobId: input.jobId ?? crypto.randomUUID(),
    deviceId: input.deviceId,
    skillId: input.skillId,
    platform: input.platform,
    goal: input.goal,
    status: input.status ?? "queued",
    currentStageId: input.currentStageId ?? null,
    createdAt,
    updatedAt: input.updatedAt ?? createdAt,
    interruptedBy: input.interruptedBy ?? null,
    lastError: input.lastError ?? null,
  };
}

export function createStageRunRecord(input) {
  const createdAt = input.createdAt ?? nowIso();
  return {
    stageId: input.stageId,
    jobId: input.jobId,
    name: input.name,
    status: input.status ?? "queued",
    input: input.input ?? {},
    expectedOutcome: input.expectedOutcome ?? "",
    runtimeRequest: input.runtimeRequest ?? null,
    runtimeResult: input.runtimeResult ?? null,
    createdAt,
    updatedAt: input.updatedAt ?? createdAt,
  };
}

export function createJobEventRecord(input) {
  return {
    jobId: input.jobId,
    type: input.type,
    ts: input.ts ?? nowIso(),
    payload: input.payload ?? {},
  };
}
