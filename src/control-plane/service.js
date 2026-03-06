import {
  readDeviceBrain,
  readJob,
  readJobEvents,
  upsertDeviceBrain,
} from "../jobs/index.js";

export class ControlPlaneService {
  #rootDir;
  #workerManager;

  constructor(opts = {}) {
    this.#rootDir = opts.rootDir;
    this.#workerManager = opts.workerManager;
  }

  async registerDevice({ deviceId, sessionKey, platform = "generic" }) {
    return await upsertDeviceBrain({
      rootDir: this.#rootDir,
      deviceId,
      sessionKey,
      platform,
      state: "idle",
    });
  }

  async resolveDevice({ deviceId }) {
    const device = await readDeviceBrain({ rootDir: this.#rootDir, deviceId });
    if (!device) {
      throw new Error(`Unknown device: ${deviceId}`);
    }
    return device;
  }

  async startOperation({ deviceId, skillId, goal, execute }) {
    const device = await this.resolveDevice({ deviceId });
    const result = await this.#workerManager.dispatchJob({
      deviceId: device.deviceId,
      sessionKey: device.sessionKey,
      platform: device.platform,
      skillId,
      goal,
      execute,
    });

    const status = await this.#workerManager.getWorkerStatus({ deviceId });
    return {
      jobId: result.jobId,
      status: result.status,
      deviceId,
      currentState: status.state,
    };
  }

  async replaceOperation({ deviceId, skillId, goal, execute, reason = "replaced" }) {
    const device = await this.resolveDevice({ deviceId });
    const result = await this.#workerManager.replaceJob({
      deviceId: device.deviceId,
      sessionKey: device.sessionKey,
      platform: device.platform,
      skillId,
      goal,
      execute,
      reason,
    });
    const status = await this.#workerManager.getWorkerStatus({ deviceId });
    return {
      jobId: result.jobId,
      status: result.status,
      deviceId,
      currentState: status.state,
    };
  }

  async getCurrentTask({ deviceId }) {
    const device = await this.resolveDevice({ deviceId });
    const status = await this.#workerManager.getWorkerStatus({ deviceId });
    return {
      deviceId,
      sessionKey: device.sessionKey,
      platform: device.platform,
      activeJobId: status.activeJobId,
      state: status.state,
    };
  }

  async getJobLogs({ jobId, limit = 20 }) {
    const job = await readJob({ rootDir: this.#rootDir, jobId });
    if (!job) {
      throw new Error(`Unknown job: ${jobId}`);
    }
    const events = await readJobEvents({ rootDir: this.#rootDir, jobId });
    return {
      jobId,
      deviceId: job.deviceId,
      status: job.status,
      events: events.slice(-Math.max(1, limit)),
    };
  }
}

export function createControlPlaneService(opts) {
  return new ControlPlaneService(opts);
}
