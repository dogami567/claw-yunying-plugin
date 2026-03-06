import path from "node:path";
import { readdir } from "node:fs/promises";

import { createControlPlaneService } from "../control-plane/index.js";
import { createDeviceWorkerManager } from "../device-worker/index.js";
import {
  appendJobEvent,
  readJob,
  updateJob,
  writeStageRun,
} from "../jobs/index.js";
import { createAutoglmRuntimeBridge, runRuntimeStage } from "../runtime/index.js";
import { parseSkillFile } from "../skills/index.js";

const DEFAULT_SKILL_DIRECTORY = path.resolve(process.cwd(), "examples", "skills");
const FRONT_INTENTS = {
  START: "start",
  REPLACE: "replace",
  STATUS: "status",
  LOGS: "logs",
};

const PLATFORM_HINTS = [
  { platform: "xiaohongshu", hints: ["小红书", "xhs"] },
  { platform: "dianping", hints: ["大众点评", "点评"] },
  { platform: "douyin", hints: ["抖音"] },
];

function normalizeMessage(message) {
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("Front message must be a non-empty string");
  }
  return message.trim();
}

function inferIntent(message) {
  if (message.includes("日志")) {
    return FRONT_INTENTS.LOGS;
  }
  if (message.includes("状态") || message.includes("进度")) {
    return FRONT_INTENTS.STATUS;
  }
  if (
    message.includes("不要运行") ||
    message.includes("切换") ||
    message.includes("改成") ||
    message.includes("换成")
  ) {
    return FRONT_INTENTS.REPLACE;
  }
  return FRONT_INTENTS.START;
}

function detectPlatform(message) {
  const normalized = message.toLowerCase();
  const matched = PLATFORM_HINTS.find((item) =>
    item.hints.some((hint) => normalized.includes(hint.toLowerCase())),
  );
  return matched?.platform ?? null;
}

function buildStageTask({ skill, stage, goal }) {
  const riskRules = skill.risks.map((risk) => `${risk.level}:${risk.rule}`).join("；");
  return [
    `平台：${skill.platform}`,
    `Skill：${skill.name}`,
    `阶段ID：${stage.id}`,
    `阶段名称：${stage.name}`,
    `运营目标：${goal}`,
    `阶段目标：${stage.objective}`,
    `执行动作：${stage.actions.join("；")}`,
    `完成判定：${stage.completionCriteria.join("；")}`,
    `风险约束：${riskRules || "无"}`,
  ].join("\n");
}

function readExpectedOutcome(stage) {
  return stage.completionCriteria.join("；");
}

function createStageRequest({ job, skill, stage, runtimeDefaults }) {
  return {
    ...runtimeDefaults,
    goal: job.goal,
    deviceId: job.deviceId,
    waitForCompletion: true,
    task: buildStageTask({ skill, stage, goal: job.goal }),
  };
}

function createRuntimeStageFailure(code, message, extras = {}) {
  const error = new Error(message);
  error.name = "RuntimeStageFailure";
  error.code = code;
  Object.assign(error, extras);
  return error;
}

async function executeSkillStages({
  rootDir,
  job,
  signal,
  skill,
  bridge,
  runtimeDefaults,
}) {
  if (!bridge) {
    throw new Error("Runtime bridge is required for single-device MVP execution");
  }

  const completedStages = [];

  for (const stage of skill.stages) {
    if (signal.aborted) {
      throw createRuntimeStageFailure("RUNTIME_STOPPED", "Stage execution aborted before start");
    }

    const runtimeRequest = createStageRequest({
      job,
      skill,
      stage,
      runtimeDefaults,
    });

    await updateJob({
      rootDir,
      jobId: job.jobId,
      patch: {
        currentStageId: stage.id,
      },
    });

    await writeStageRun({
      rootDir,
      jobId: job.jobId,
      stageId: stage.id,
      name: stage.name,
      status: "running",
      input: {
        goal: job.goal,
        skillId: skill.id,
      },
      expectedOutcome: readExpectedOutcome(stage),
      runtimeRequest,
      runtimeResult: null,
    });

    await appendJobEvent({
      rootDir,
      jobId: job.jobId,
      type: "planner.stage_started",
      payload: {
        stageId: stage.id,
        stageName: stage.name,
      },
    });

    try {
      const runtimeResult = await runRuntimeStage({
        rootDir,
        jobId: job.jobId,
        bridge,
        request: runtimeRequest,
      });

      completedStages.push(stage.id);

      await writeStageRun({
        rootDir,
        jobId: job.jobId,
        stageId: stage.id,
        name: stage.name,
        status: "completed",
        input: {
          goal: job.goal,
          skillId: skill.id,
        },
        expectedOutcome: readExpectedOutcome(stage),
        runtimeRequest,
        runtimeResult,
      });

      await appendJobEvent({
        rootDir,
        jobId: job.jobId,
        type: "planner.stage_completed",
        payload: {
          stageId: stage.id,
          runId: runtimeResult.runId,
          eventCount: runtimeResult.events.length,
        },
      });
    } catch (error) {
      const status = signal.aborted || error?.code === "RUNTIME_STOPPED" ? "stopped" : "failed";

      await writeStageRun({
        rootDir,
        jobId: job.jobId,
        stageId: stage.id,
        name: stage.name,
        status,
        input: {
          goal: job.goal,
          skillId: skill.id,
        },
        expectedOutcome: readExpectedOutcome(stage),
        runtimeRequest,
        runtimeResult: error?.result ?? null,
      });

      await appendJobEvent({
        rootDir,
        jobId: job.jobId,
        type: `planner.stage_${status}`,
        payload: {
          stageId: stage.id,
          code: error?.code ?? null,
          message: error instanceof Error ? error.message : String(error),
        },
      });

      throw error;
    }
  }

  await updateJob({
    rootDir,
    jobId: job.jobId,
    patch: {
      currentStageId: null,
    },
  });

  return {
    skillId: skill.id,
    platform: skill.platform,
    goal: job.goal,
    totalStages: skill.stages.length,
    completedStages,
  };
}

export class SingleDeviceOperationsMvpService {
  #rootDir;
  #skillDirectory;
  #runtimeBridge;
  #runtimeDefaults;
  #workerManager;
  #controlPlane;
  #skills = new Map();
  #platformSkillMap = new Map();

  constructor(opts = {}) {
    this.#rootDir = opts.rootDir;
    this.#skillDirectory = path.resolve(opts.skillDirectory ?? DEFAULT_SKILL_DIRECTORY);
    this.#runtimeBridge =
      opts.runtimeBridge ??
      (opts.runtimeApiUrl
        ? createAutoglmRuntimeBridge({
            apiUrl: opts.runtimeApiUrl,
          })
        : null);
    this.#runtimeDefaults = {
      deviceType: "adb",
      waitForCompletion: true,
      timeoutMs: 120000,
      ...opts.runtimeDefaults,
    };
    this.#workerManager =
      opts.workerManager ??
      createDeviceWorkerManager({
        rootDir: this.#rootDir,
        runtimeBridge: this.#runtimeBridge,
      });
    this.#controlPlane =
      opts.controlPlane ??
      createControlPlaneService({
        rootDir: this.#rootDir,
        workerManager: this.#workerManager,
      });
  }

  async loadSkillDirectory() {
    const entries = await readdir(this.#skillDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".skill.json")) {
        continue;
      }
      await this.registerSkillFile(path.join(this.#skillDirectory, entry.name));
    }
    return this.listSkills();
  }

  async registerSkillFile(filePath) {
    const skill = await parseSkillFile(filePath);
    this.#skills.set(skill.id, skill);
    this.#platformSkillMap.set(skill.platform, skill.id);
    return skill;
  }

  listSkills() {
    return [...this.#skills.values()].map((skill) => ({
      id: skill.id,
      platform: skill.platform,
      stageCount: skill.stages.length,
    }));
  }

  async registerDevice(input) {
    return await this.#controlPlane.registerDevice(input);
  }

  async handleFrontMessage({ deviceId, message, jobId, limit, runtimeOverrides }) {
    const normalizedMessage = normalizeMessage(message);
    const intent = inferIntent(normalizedMessage);

    if (intent === FRONT_INTENTS.STATUS) {
      return {
        intent,
        ...(await this.#controlPlane.getCurrentTask({ deviceId })),
      };
    }

    if (intent === FRONT_INTENTS.LOGS) {
      const resolvedJobId = jobId ?? (await this.#controlPlane.getCurrentTask({ deviceId })).activeJobId;
      if (!resolvedJobId) {
        throw new Error("No active job available for log query");
      }
      return {
        intent,
        ...(await this.#controlPlane.getJobLogs({ jobId: resolvedJobId, limit })),
      };
    }

    const platform = detectPlatform(normalizedMessage);
    const skill = await this.#resolveSkill({
      platform,
    });

    if (intent === FRONT_INTENTS.REPLACE) {
      return {
        intent,
        ...(await this.#controlPlane.replaceOperation({
          deviceId,
          skillId: skill.id,
          goal: normalizedMessage,
          reason: "frontdesk_switch",
          execute: this.#createExecutor({ skill, runtimeOverrides }),
        })),
      };
    }

    return {
      intent,
      ...(await this.#controlPlane.startOperation({
        deviceId,
        skillId: skill.id,
        goal: normalizedMessage,
        execute: this.#createExecutor({ skill, runtimeOverrides }),
      })),
    };
  }

  async getCurrentTask({ deviceId }) {
    return await this.#controlPlane.getCurrentTask({ deviceId });
  }

  async getJobLogs({ jobId, limit = 20 }) {
    return await this.#controlPlane.getJobLogs({ jobId, limit });
  }

  async getDeviceLogs({ deviceId, limit = 20 }) {
    return await this.#controlPlane.getDeviceSummary({ deviceId, limit });
  }

  async getFleetOverview({ deviceIds, includeLogs = false, limit = 20 } = {}) {
    const statuses = await this.#controlPlane.getFleetStatus({ deviceIds });
    if (!includeLogs) {
      return statuses;
    }

    return await Promise.all(
      statuses.map(async (status) => await this.#controlPlane.getDeviceSummary({ deviceId: status.deviceId, limit })),
    );
  }

  async waitForJob({ deviceId, jobId }) {
    await this.#workerManager.waitForJob({ deviceId, jobId });
    return await readJob({ rootDir: this.#rootDir, jobId });
  }

  #createExecutor({ skill, runtimeOverrides }) {
    return async ({ job, signal }) =>
      await executeSkillStages({
        rootDir: this.#rootDir,
        job,
        signal,
        skill,
        bridge: this.#runtimeBridge,
        runtimeDefaults: {
          ...this.#runtimeDefaults,
          ...runtimeOverrides,
        },
      });
  }

  async #resolveSkill({ platform }) {
    if (this.#skills.size === 0) {
      await this.loadSkillDirectory();
    }

    if (platform) {
      const skillId = this.#platformSkillMap.get(platform);
      const skill = skillId ? this.#skills.get(skillId) : null;
      if (skill) {
        return skill;
      }
    }

    if (this.#skills.size === 1) {
      return this.#skills.values().next().value;
    }

    throw new Error(platform ? `No skill loaded for platform: ${platform}` : "Unable to resolve target skill");
  }
}

export function createSingleDeviceOperationsMvpService(opts) {
  return new SingleDeviceOperationsMvpService(opts);
}
