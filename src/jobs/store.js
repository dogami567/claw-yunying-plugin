import path from "node:path";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";

import {
  createDeviceBrainRecord,
  createJobEventRecord,
  createOperationJobRecord,
  createStageRunRecord,
} from "./models.js";

function resolveStoreRoot(rootDir) {
  return rootDir ? path.resolve(rootDir) : path.resolve(process.cwd(), ".claw-yunying");
}

function resolvePaths(rootDir) {
  const base = resolveStoreRoot(rootDir);
  return {
    base,
    deviceBrainsDir: path.join(base, "device-brains"),
    jobsDir: path.join(base, "jobs"),
  };
}

async function ensureStore(rootDir) {
  const paths = resolvePaths(rootDir);
  await mkdir(paths.deviceBrainsDir, { recursive: true });
  await mkdir(paths.jobsDir, { recursive: true });
  return paths;
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readJson(filePath) {
  const text = await readFile(filePath, "utf8");
  return JSON.parse(text);
}

function deviceBrainPath(rootDir, deviceId) {
  return path.join(resolvePaths(rootDir).deviceBrainsDir, `${deviceId}.json`);
}

function jobDir(rootDir, jobId) {
  return path.join(resolvePaths(rootDir).jobsDir, jobId);
}

function jobPath(rootDir, jobId) {
  return path.join(jobDir(rootDir, jobId), "job.json");
}

function eventsPath(rootDir, jobId) {
  return path.join(jobDir(rootDir, jobId), "events.jsonl");
}

function stagesDir(rootDir, jobId) {
  return path.join(jobDir(rootDir, jobId), "stages");
}

function stageRunPath(rootDir, jobId, stageId) {
  return path.join(stagesDir(rootDir, jobId), `${stageId}.json`);
}

export async function upsertDeviceBrain(input) {
  const paths = await ensureStore(input.rootDir);
  const filePath = deviceBrainPath(paths.base, input.deviceId);
  let existing = null;
  try {
    existing = await readJson(filePath);
  } catch {
    existing = null;
  }
  const record = createDeviceBrainRecord({ ...existing, ...input });
  await writeJson(filePath, record);
  return record;
}

export async function readDeviceBrain({ rootDir, deviceId }) {
  try {
    return await readJson(deviceBrainPath(rootDir, deviceId));
  } catch {
    return null;
  }
}

export async function listDeviceBrains({ rootDir }) {
  const paths = await ensureStore(rootDir);
  const entries = await readdir(paths.deviceBrainsDir, { withFileTypes: true });
  const devices = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }
    devices.push(await readJson(path.join(paths.deviceBrainsDir, entry.name)));
  }

  return devices.sort((left, right) => left.deviceId.localeCompare(right.deviceId));
}

export async function createJob(input) {
  const paths = await ensureStore(input.rootDir);
  const record = createOperationJobRecord(input);
  await mkdir(jobDir(paths.base, record.jobId), { recursive: true });
  await writeJson(jobPath(paths.base, record.jobId), record);
  return record;
}

export async function readJob({ rootDir, jobId }) {
  try {
    return await readJson(jobPath(rootDir, jobId));
  } catch {
    return null;
  }
}

export async function updateJob({ rootDir, jobId, patch }) {
  const existing = await readJob({ rootDir, jobId });
  if (!existing) {
    throw new Error(`Unknown job: ${jobId}`);
  }
  const updated = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(jobPath(rootDir, jobId), updated);
  return updated;
}

export async function listJobsByDevice({ rootDir, deviceId }) {
  const paths = await ensureStore(rootDir);
  const entries = await readdir(paths.jobsDir, { withFileTypes: true });
  const jobs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const item = await readJob({ rootDir: paths.base, jobId: entry.name });
    if (item?.deviceId === deviceId) {
      jobs.push(item);
    }
  }
  return jobs.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export async function writeStageRun(input) {
  const record = createStageRunRecord(input);
  await writeJson(stageRunPath(input.rootDir, record.jobId, record.stageId), record);
  return record;
}

export async function readStageRuns({ rootDir, jobId }) {
  const dir = stagesDir(rootDir, jobId);
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      records.push(await readJson(path.join(dir, entry.name)));
    }
    return records.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  } catch {
    return [];
  }
}

export async function appendJobEvent(input) {
  const record = createJobEventRecord(input);
  const filePath = eventsPath(input.rootDir, input.jobId);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "a" });
  return record;
}

export async function readJobEvents({ rootDir, jobId }) {
  try {
    const text = await readFile(eventsPath(rootDir, jobId), "utf8");
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}
