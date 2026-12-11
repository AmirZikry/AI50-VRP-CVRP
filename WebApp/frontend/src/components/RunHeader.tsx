import { useRunStore } from "@/store/runStore";

export function RunHeader() {
    const run = useRunStore((s) => s.currentRun);
    const fromBatch = useRunStore((s) => s.batch.some((r) => r.id === s.currentRun?.id));
    if (!run) return null;

    return (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold tracking-normal text-foreground">
                {run.solver}
                {run.optimizer ? ` + ${run.optimizer}` : ""}
            </h2>
            {fromBatch && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                    Best of Run all
                </span>
            )}
            <span className="text-xs font-mono text-muted-foreground">{run.instance}</span>
        </div>
    );
}