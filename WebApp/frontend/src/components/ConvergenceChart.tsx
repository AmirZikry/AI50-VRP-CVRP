import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import { useRunStore } from "@/store/runStore";

export default function ConvergenceChart() {
  const run = useRunStore((s) => s.currentRun);
  const instanceData = useRunStore((s) => s.instanceData);

  if (!run) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">
        No convergence data available — run a solver first
      </div>
    );
  }

  if (!run.history || run.history.length === 0) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center gap-1 text-center px-4 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {run.solver}
          {run.optimizer ? ` + ${run.optimizer}` : ""}
        </span>
        <span>
          Single-pass solver without iterative convergence history (Final cost:{" "}
          <strong className="text-foreground">{run.cost.toLocaleString()}</strong>).
        </span>
        <span className="text-[11px]">
          Try Genetic Algorithm, Ant Colony, or add Simulated Annealing / Tabu Search.
        </span>
      </div>
    );
  }

  const startCost = run.history[0].cost;
  const endCost = run.history[run.history.length - 1].cost;
  const improvement = startCost > 0 ? ((startCost - endCost) / startCost) * 100 : 0;
  const bksCost = instanceData?.bestKnown?.cost ?? null;

  return (
    <div className="h-full w-full flex flex-col gap-2 overflow-hidden">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
        <span>
          Start: <strong className="text-foreground">{startCost.toLocaleString()}</strong>
          {" → "}
          Best: <strong className="text-foreground">{endCost.toLocaleString()}</strong>
        </span>
        <span>
          Improvement:{" "}
          <strong className="text-emerald-600">{improvement.toFixed(2)}%</strong>
          {bksCost !== null && (
            <>
              {" · "}BKS: <strong className="text-foreground">{bksCost.toLocaleString()}</strong>
            </>
          )}
        </span>
      </div>

      <div className="flex-1 min-h-0 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={run.history} margin={{ top: 8, right: 16, bottom: 12, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis
              dataKey="t"
              label={{ value: "Iteration", position: "insideBottomRight", offset: -4, fontSize: 10 }}
              tick={{ fontSize: 10 }}
              stroke="#94a3b8"
            />
            <YAxis
              label={{ value: "Cost", angle: -90, position: "insideLeft", offset: 4, fontSize: 10 }}
              tick={{ fontSize: 10 }}
              stroke="#94a3b8"
              domain={["auto", "auto"]}
            />
            <Tooltip
              contentStyle={{ fontSize: 11, borderRadius: 8, border: "1px solid #dce4ee" }}
              formatter={(value) => [
                typeof value === "number" ? value.toLocaleString() : String(value ?? ""),
                "Best Cost",
              ]}
              labelFormatter={(label) => `Iteration ${label}`}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {bksCost !== null && (
              <ReferenceLine
                y={bksCost}
                stroke="#22c55e"
                strokeDasharray="4 4"
                label={{
                  value: `BKS (${bksCost.toLocaleString()})`,
                  position: "insideTopRight",
                  fontSize: 10,
                  fill: "#16a34a",
                }}
              />
            )}
            <Line
              type="monotone"
              dataKey="cost"
              name="Best Cost"
              stroke="#3973b9"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
