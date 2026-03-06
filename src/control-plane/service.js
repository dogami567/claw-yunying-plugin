import {
  listDeviceBrains,
  listJobsByDevice,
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

  async listDevices() {
    return await listDeviceBrains({ rootDir: this.#rootDir });
  }

  async getFleetStatus({ deviceIds } = {}) {
    const devices =
      Array.isArray(deviceIds) && deviceIds.length > 0
        ? await Promise.all(
            deviceIds.map(async (deviceId) => {
              try {
                return await this.resolveDevice({ deviceId });
              } catch {
                return {
                  deviceId,
                  sessionKey: null,
                  platform: null,
                  activeJobId: null,
                  state: "missing",
                };
              }
            }),
          )
        : await this.listDevices();

    return await Promise.all(
      devices.map(async (device) => {
        if (device.state === "missing") {
          return device;
        }

        const status = await this.#workerManager.getWorkerStatus({
          deviceId: device.deviceId,
        });
        return {
          deviceId: device.deviceId,
          sessionKey: device.sessionKey,
          platform: device.platform,
          activeJobId: status.activeJobId,
          state: status.state,
        };
      }),
    );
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

  async getDeviceSummary({ deviceId, limit = 20 }) {
    const status = await this.getFleetStatus({ deviceIds: [deviceId] });
    const current = status[0];

    if (!current || current.state === "missing") {
      return {
        deviceId,
        sessionKey: null,
        platform: null,
        activeJobId: null,
        state: "missing",
        latestJobId: null,
        latestJobStatus: null,
        events: [],
      };
    }

    const jobs = await listJobsByDevice({
      rootDir: this.#rootDir,
      deviceId,
    });
    const latestJob = jobs.at(-1) ?? null;

    if (!latestJob) {
      return {
        ...current,
        latestJobId: null,
        latestJobStatus: null,
        events: [],
      };
    }

    const logs = await this.getJobLogs({
      jobId: latestJob.jobId,
      limit,
    });

    return {
      ...current,
      latestJobId: latestJob.jobId,
      latestJobStatus: latestJob.status,
      events: logs.events,
    };
  }
}

export function createControlPlaneService(opts) {
  return new ControlPlaneService(opts);
}
