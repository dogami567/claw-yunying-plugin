import { appendJobEvent, createJob, readDeviceBrain, updateJob, upsertDeviceBrain } from "../jobs/index.js";

function nowIso() {
  return new Date().toISOString();
}

function createWorkerState(record) {
  return {
    ...record,
    activeJobId: null,
    currentPromise: null,
    currentAbortController: null,
    terminationOverride: null,
  };
}

export class DeviceWorkerManager {
  #rootDir;
  #runtimeBridge;
  #workers = new Map();

  constructor(opts = {}) {
    this.#rootDir = opts.rootDir;
    this.#runtimeBridge = opts.runtimeBridge ?? null;
  }

  async ensureWorker({ deviceId, sessionKey, platform = "generic" }) {
    const saved = await upsertDeviceBrain({
      rootDir: this.#rootDir,
      deviceId,
      sessionKey,
      platform,
      state: "idle",
    });

    const existing = this.#workers.get(deviceId);
    if (existing) {
      return existing;
    }

    const state = createWorkerState(saved);
    this.#workers.set(deviceId, state);
    return state;
  }

  async getWorkerStatus({ deviceId }) {
    const stored = await readDeviceBrain({ rootDir: this.#rootDir, deviceId });
    const state = this.#workers.get(deviceId);
    return {
      deviceId,
      sessionKey: state?.sessionKey ?? stored?.sessionKey ?? null,
      platform: state?.platform ?? stored?.platform ?? null,
      activeJobId: state?.activeJobId ?? stored?.activeJobId ?? null,
      state: state?.activeJobId ? "busy" : stored?.state ?? "missing",
    };
  }

  async dispatchJob({ deviceId, sessionKey, platform, skillId, goal, execute }) {
    const worker = await this.ensureWorker({ deviceId, sessionKey, platform });
    if (worker.activeJobId) {
      throw new Error(`Device worker already active for ${deviceId}`);
    }

    const job = await createJob({
      rootDir: this.#rootDir,
      deviceId,
      skillId,
      platform,
      goal,
      status: "accepted",
    });

    const abortController = new AbortController();
    worker.activeJobId = job.jobId;
    worker.currentAbortController = abortController;

    await upsertDeviceBrain({
      rootDir: this.#rootDir,
      deviceId,
      sessionKey,
      platform,
      state: "busy",
      activeJobId: job.jobId,
    });

    worker.currentPromise = this.#runJob({
      worker,
      job,
      execute,
      signal: abortController.signal,
    });

    return {
      jobId: job.jobId,
      status: "accepted",
      acceptedAt: nowIso(),
    };
  }

  async stopActiveJob({ deviceId, reason = "stopped" }) {
    const worker = this.#workers.get(deviceId);
    if (!worker?.activeJobId) {
      return { ok: true, stopped: false, message: "no active job" };
    }

    const jobId = worker.activeJobId;
    worker.terminationOverride = {
      status: "stopped",
      payload: { reason },
    };
    worker.currentAbortController?.abort(new Error(reason));

    if (this.#runtimeBridge?.stop) {
      await this.#runtimeBridge.stop({ deviceId, jobId, reason });
    }

    await appendJobEvent({
      rootDir: this.#rootDir,
      jobId,
      type: "job.stop_requested",
      payload: { deviceId, reason },
    });

    return { ok: true, stopped: true, jobId };
  }

  async replaceJob({ deviceId, sessionKey, platform, skillId, goal, execute, reason = "replaced" }) {
    const worker = await this.ensureWorker({ deviceId, sessionKey, platform });
    if (!worker.activeJobId) {
      return await this.dispatchJob({ deviceId, sessionKey, platform, skillId, goal, execute });
    }

    const previousJobId = worker.activeJobId;
    const replacement = await createJob({
      rootDir: this.#rootDir,
      deviceId,
      skillId,
      platform,
      goal,
      status: "accepted",
    });

    worker.terminationOverride = {
      status: "interrupted",
      payload: {
        reason,
        replacedBy: replacement.jobId,
      },
    };

    await updateJob({
      rootDir: this.#rootDir,
      jobId: previousJobId,
      patch: {
        status: "interrupted",
        interruptedBy: replacement.jobId,
      },
    });

    await appendJobEvent({
      rootDir: this.#rootDir,
      jobId: previousJobId,
      type: "job.replaced",
      payload: { replacedBy: replacement.jobId, reason },
    });

    if (this.#runtimeBridge?.stop) {
      await this.#runtimeBridge.stop({ deviceId, jobId: previousJobId, reason });
    }

    worker.currentAbortController?.abort(new Error(reason));
    if (worker.currentPromise) {
      await worker.currentPromise;
    }

    return await this.#dispatchExistingJob({
      worker,
      job: replacement,
      sessionKey,
      platform,
      execute,
    });
  }

  async waitForJob({ deviceId, jobId }) {
    const worker = this.#workers.get(deviceId);
    if (!worker?.currentPromise || worker.activeJobId !== jobId) {
      return;
    }
    await worker.currentPromise;
  }

  async #runJob({ worker, job, execute, signal }) {
    const finish = async (status, payload = {}) => {
      const override = worker.terminationOverride;
      const finalStatus = override?.status ?? status;
      const finalPayload = override
        ? {
            ...payload,
            ...override.payload,
            lastError: override.payload?.reason ?? payload.lastError ?? null,
          }
        : payload;
      await updateJob({
        rootDir: this.#rootDir,
        jobId: job.jobId,
        patch: {
          status: finalStatus,
          lastError: finalPayload.lastError ?? null,
          currentStageId: finalPayload.currentStageId ?? null,
        },
      });
      await appendJobEvent({
        rootDir: this.#rootDir,
        jobId: job.jobId,
        type: `job.${finalStatus}`,
        payload: finalPayload,
      });
      await upsertDeviceBrain({
        rootDir: this.#rootDir,
        deviceId: job.deviceId,
        sessionKey: worker.sessionKey,
        platform: worker.platform,
        state: "idle",
        activeJobId: null,
      });
      worker.activeJobId = null;
      worker.currentAbortController = null;
      worker.currentPromise = null;
      worker.terminationOverride = null;
    };

    await appendJobEvent({
      rootDir: this.#rootDir,
      jobId: job.jobId,
      type: "job.started",
      payload: { deviceId: job.deviceId, skillId: job.skillId },
    });
    await updateJob({
      rootDir: this.#rootDir,
      jobId: job.jobId,
      patch: { status: "running" },
    });

    try {
      const result = await execute({ job, signal });
      if (result?.status === "failed") {
        const error = new Error(result.message ?? "Job execution failed");
        error.code = "RUNTIME_FAILED";
        error.result = result;
        throw error;
      }
      if (result?.status === "stopped") {
        const error = new Error(result.message ?? "Job execution stopped");
        error.code = "RUNTIME_STOPPED";
        error.result = result;
        throw error;
      }
      await finish("completed", { result });
    } catch (error) {
      const aborted = signal.aborted || error?.code === "RUNTIME_STOPPED";
      await finish(aborted ? "stopped" : "failed", {
        lastError: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async #dispatchExistingJob({ worker, job, sessionKey, platform, execute }) {
    const abortController = new AbortController();
    worker.activeJobId = job.jobId;
    worker.currentAbortController = abortController;
    worker.sessionKey = sessionKey;
    worker.platform = platform;

    await upsertDeviceBrain({
      rootDir: this.#rootDir,
      deviceId: job.deviceId,
      sessionKey,
      platform,
      state: "busy",
      activeJobId: job.jobId,
    });

    worker.currentPromise = this.#runJob({
      worker,
      job,
      execute,
      signal: abortController.signal,
    });

    return {
      jobId: job.jobId,
      status: "accepted",
      acceptedAt: nowIso(),
    };
  }
}

export function createDeviceWorkerManager(opts) {
  return new DeviceWorkerManager(opts);
}
