import { create } from "zustand";
import type { RunResult, RunSettings, InstanceData } from "@/types";
import { cancelActiveJob } from "@/lib/api";

type Progress = { done: number; total: number };

type RunStore = {
    status: "idle" | "running" | "done" | "failed";
    runToken: number;
    settings: RunSettings;                              // what the user picked in the sidebar
    runs: RunResult[];                                  // history of every run (benchmark page)
    batch: RunResult[];                                 // result of 'run all'
    currentRun: RunResult | null;                       // result of 'run solver'
    instanceData: InstanceData | null;                  // coords & demands for the route visualiser
    progress: Progress | null;                          // 'run all' progress bar
    setStatus: (s: RunStore["status"]) => void;
    setSettings: (patch: Partial<RunSettings>) => void;
    cancelRun: () => void;
    addRun: (r: RunResult) => void;
    setBatch: (b: RunResult[]) => void;
    setInstanceData: (d: InstanceData) => void;
    setProgress: (p: Progress | null) => void;
};

export const DEFAULT_SETTINGS: RunSettings = {
    instance: "XML100_1111_01",
    solver: "Clarke-Wright",
    optimizer: null,
};

function pickBest(batch: RunResult[]): RunResult | null {
    return [...batch].filter((r) => r.valid).sort((a, b) => a.gap - b.gap)[0] ?? null;
}

export const useRunStore = create<RunStore>((set, get) => ({
    status: "idle",
    settings: DEFAULT_SETTINGS,
    runs: [],
    currentRun: null,
    batch: [],
    instanceData: null,
    progress: null,
    runToken: 0,
    setStatus: (status) => set({ status }),

    setSettings: (patch) => {
        const s = get();
        const next = { ...s.settings, ...patch };
        const changed =
            next.instance !== s.settings.instance ||
            next.solver !== s.settings.solver ||
            next.optimizer !== s.settings.optimizer;
        if (!changed) {
            set({ settings: next });
            return;
        }
        if (s.status === "running") cancelActiveJob();         
        set({
            settings: next,
            currentRun: null,                        
            status: "idle",
            progress: null,
            runToken: s.runToken + 1,
            instanceData: next.instance !== s.settings.instance ? null : s.instanceData,
        });
    },

    cancelRun: () => {
        cancelActiveJob();                                       
        set((s) => ({ status: "idle", progress: null, runToken: s.runToken + 1 }));
    },
    addRun: (r) => set((s) => ({ runs: [...s.runs, r], currentRun: r, batch: [], status: "done", progress: null })),
    setBatch: (batch) => set((s) => ({ batch, currentRun: pickBest(batch), runs: [...s.runs, ...batch], status: "done", progress: null })),
    setInstanceData: (d) => set({ instanceData: d }),
    setProgress: (progress) => set({ progress }),
}));