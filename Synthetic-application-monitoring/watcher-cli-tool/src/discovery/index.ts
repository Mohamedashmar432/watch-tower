import type { DiscoveredJob as LinuxJob } from "./linux.js";
import type { DiscoveredJob as WindowsJob, JobFilter } from "./windows.js";

export type DiscoveredJob = LinuxJob & WindowsJob; // same shape
export type { JobFilter };

export async function discoverJobs(deviceId: string, filter: JobFilter = "all"): Promise<DiscoveredJob[]> {
  if (process.platform === "win32") {
    const { discoverAllWindows } = await import("./windows.js");
    return discoverAllWindows(deviceId, filter) as DiscoveredJob[];
  } else {
    const { discoverAllLinux } = await import("./linux.js");
    return discoverAllLinux(deviceId) as DiscoveredJob[];
  }
}
