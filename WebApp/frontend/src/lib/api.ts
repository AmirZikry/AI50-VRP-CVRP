// frontend that will call backend nanti
import type { RunSettings, RunResult, RunType, InstanceData } from "@/types";

const API_URL: string = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
const POLL_MS = 1000;

type ApiRow = {
  type: RunType;
  solver: string;
  optimizer: string | null;
  cost: number | null;
  gap: number | null;
  vehicles: number | null;
  valid: boolean;
  runtime: number;
  routes: number[][];
  history: { t: number; cost: number }[];
  error: string | null;
};

type JobStatus = "running" | "done" | "failed" | "cancelled";
type Job = {
  job_id: string;
  status: JobStatus;
  rows: ApiRow[];
  done: number;
  total: number;
  error: string | null;
};

async function postSolutions(
  instanceName: string,
  solvers: string[] | "all",
  optimizer: string | null,
  onProgress?: (done: number, total: number) => void,
): Promise<ApiRow[]> {
  const gen = ++generation;

  let res = await apiFetch("/solutions/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instanceName, solvers, optimizer }),
  });
  if (res.status === 409) {
    const body = await res.clone().json().catch(() => null);
    const staleId = body?.detail?.job_id;
    if (typeof staleId === "string" && staleId) {
      await apiFetch(`/solutions/${staleId}`, { method: "DELETE" }).catch(() => null);
      if (gen !== generation) throw new JobCancelledError();
      res = await apiFetch("/solutions/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instanceName, solvers, optimizer }),
      });
    }
  }
  if (!res.ok) throw new Error(await errorMessage(res, "Request failed")); 
  const { job_id } = (await res.json()) as { job_id: string };

  if (gen !== generation) {
    deleteJob(job_id);
    throw new JobCancelledError();
  }
  activeJobId = job_id;

  try {
    while (true) {
      const job = await getJob(job_id);
      if (gen !== generation) throw new JobCancelledError();
      onProgress?.(job.done, job.total);
      if (job.status === "done") return job.rows;
      if (job.status === "failed") throw new Error(job.error ?? "The run failed");
      if (job.status === "cancelled") throw new JobCancelledError();
      await sleep(POLL_MS);
      if (gen !== generation) throw new JobCancelledError();
    }
  } finally {
    if (activeJobId === job_id) activeJobId = null;
  }
}

// ApiRow (backend) -> RunResult
function toRunResult(row: ApiRow, instance: string): RunResult {
  if (row.error || row.cost === null || row.gap === null || row.vehicles === null) {
    throw new Error(row.error ?? "The run failed");
  }
  return {
    id: crypto.randomUUID(),
    instance,
    type: row.type,
    solver: row.solver,
    optimizer: row.optimizer,
    cost: row.cost,
    gap: row.gap,
    vehicles: row.vehicles,
    runtime: row.runtime,
    valid: row.valid,
    routes: row.routes,
    history: row.history,
  };
}

// "Run solver": one solver with or w/o optimizer
export async function startRun(s: RunSettings): Promise<RunResult> {
  const rows = await postSolutions(s.instance, [s.solver], s.optimizer);
  const row = rows.find((r) => r.optimizer === s.optimizer);
  if (!row) throw new Error("The backend returned no result for this configuration.");
  return toRunResult(row, s.instance);
}

// "Run all": every solver (15 rows)
export async function startRunAll(
  instance: string,
  onProgress?: (done: number, total: number) => void,
): Promise<RunResult[]> {
  const rows = await postSolutions(instance, "all", "all", onProgress);
  const ok: RunResult[] = [];
  for (const row of rows) {
    try {
      ok.push(toRunResult(row, instance));
    } catch (e) {
      console.warn(`${row.solver} + ${row.optimizer} failed:`, (e as Error).message);   // skip failed rows
    }
  }
  if (ok.length === 0) throw new Error("All runs failed.");
  return ok;
}

// Names of every instance the backend knows (GET /options/). Fetched once, then reused.
let instanceNames: Promise<string[]> | null = null;
export function getInstanceNames(): Promise<string[]> {
  instanceNames ??= fetch(`${API_URL}/options/`)
    .then((res) => {
      if (!res.ok) throw new Error(`Could not load the instance list (${res.status}).`);
      return res.json();
    })
    .then((data) => data.instances as string[])
    .catch((e) => {
      instanceNames = null;
      throw new Error(e instanceof TypeError ? `Cannot reach the backend at ${API_URL}.` : e.message);
    });
  return instanceNames;
}

// Used by Sidebar to fill the solver / optimizer dropdowns (GET /options/)
export async function getInstanceList(signal?: AbortSignal) {
  const res = await fetch(`${API_URL}/options/`, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch options (${res.status})`);
  }
  return res.json();
}

/** Fetch instance geometry (coords + demands) for the route visualiser.
 *  Calls GET /options/instance/{name} on the backend. */
export async function fetchInstanceData(instanceName: string): Promise<InstanceData> {
  const res = await fetch(`${API_URL}/instances/${encodeURIComponent(instanceName)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(
      typeof body?.detail === "string"
        ? body.detail
        : `Failed to load instance data (${res.status})`,
    );
  }
  return res.json();
}

export async function exportBenchmarkExcel(instanceName: string, results: RunResult[]): Promise<void> {
  const res = await fetch(`${API_URL}/solutions/export-excel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      instanceName,
      results: results.map((r) => ({
        type: r.type,
        solver: r.solver,
        optimizer: r.optimizer,
        cost: r.cost,
        gap: r.gap,
        runtime: r.runtime,
        valid: r.valid,
      })),
    }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `Export failed (${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `benchmark_${instanceName}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
// job_id and cancel
export class JobCancelledError extends Error {
  constructor() { super("Run cancelled");}
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (typeof d?.message === "string") return d.message;
  return `${fallback} (${res.status})`;
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new Error(`Cannot reach the backend at ${API_URL}. Is it running?`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let generation = 0; 
let activeJobId: string | null = null;
function deleteJob(id: string) {
  void fetch(`${API_URL}/solutions/${id}`, { method: "DELETE" }).catch(() => {});
}

export function cancelActiveJob(): void {
  generation++;
  if (activeJobId) deleteJob(activeJobId);
  activeJobId = null;
}

async function getJob(id: string): Promise<Job> {
  const res = await apiFetch(`/solutions/${id}`);
  if (res.status === 404) throw new Error("The run was lost (did the server restart?)");
  if (!res.ok) throw new Error(await errorMessage(res, "Could not read the run status"));
  return res.json();
}