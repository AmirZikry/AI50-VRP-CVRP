import { useState, useMemo, useRef, useEffect } from "react";
import { ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { useRunStore } from "@/store/runStore";

/* ── colour palette for routes ─────────────────────────────── */
const ROUTE_COLORS = [
  "#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#8b5cf6",
  "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#06b6d4",
  "#84cc16", "#e11d48", "#0ea5e9", "#a855f7", "#10b981",
  "#d946ef", "#eab308", "#64748b", "#f43f5e", "#2dd4bf",
  "#7c3aed", "#fb923c", "#0284c7", "#c026d3", "#16a34a",
];

const TOOLTIP_W = 196;
const TOOLTIP_H = 74;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;

/* ── Tooltip floating card ─────────────────────────────────── */
function NodeTooltip({
  x,
  y,
  canvasW,
  canvasH,
  nodeIdx,
  demand,
  coord,
  routeIndices,
}: {
  x: number;
  y: number;
  canvasW: number;
  canvasH: number;
  nodeIdx: number;
  demand: number;
  coord: [number, number];
  routeIndices: number[];
}) {
  const tx = Math.max(4, Math.min(x + 12 + TOOLTIP_W > canvasW ? x - TOOLTIP_W - 12 : x + 12, canvasW - TOOLTIP_W - 4));
  const ty = Math.max(4, Math.min(y - TOOLTIP_H - 10 < 4 ? y + 12 : y - TOOLTIP_H - 10, canvasH - TOOLTIP_H - 4));

  const routeText =
    nodeIdx === 0
      ? `Depot (${routeIndices.length} routes)`
      : routeIndices.length > 0
        ? routeIndices.map((r) => `R${r + 1}`).join(", ")
        : "Unassigned";

  return (
    <g pointerEvents="none">
      <foreignObject x={tx} y={ty} width={TOOLTIP_W} height={TOOLTIP_H}>
        <div
          style={{
            background: "white",
            border: "1px solid #cbd5e1",
            borderRadius: 8,
            padding: "6px 10px",
            fontSize: 11,
            lineHeight: 1.45,
            boxShadow: "0 4px 12px rgba(0,0,0,.14)",
            color: "#0f172a",
          }}
        >
          <div style={{ fontWeight: 700, display: "flex", justifyContent: "space-between", gap: 6 }}>
            <span>{nodeIdx === 0 ? "Depot (0)" : `Customer ${nodeIdx}`}</span>
            <span style={{ color: "#3973b9", fontWeight: 600 }}>{routeText}</span>
          </div>
          <div style={{ color: "#475569" }}>
            Demand: <strong style={{ color: "#0f172a" }}>{demand}</strong>
          </div>
          <div style={{ color: "#64748b", fontFamily: "monospace", fontSize: 10 }}>
            Coords: ({coord[0]}, {coord[1]})
          </div>
        </div>
      </foreignObject>
    </g>
  );
}

export default function RouteVisualizer() {
  const run = useRunStore((s) => s.currentRun);
  const instanceData = useRunStore((s) => s.instanceData);
  const [activeRoute, setActiveRoute] = useState<number | null>(null);
  const [hoveredNode, setHoveredNode] = useState<number | null>(null);
  const [selectedNode, setSelectedNode] = useState<number | null>(null);

  /* ── Canvas size & pan/zoom state ────────────────────────── */
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 600, height: 400 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [run, instanceData]);

  // Reset zoom/pan when switching instances
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedNode(null);
    setActiveRoute(null);
  }, [instanceData?.name]);

  /* ── derived geometry (centered & filling available space) ─ */
  const nodes = useMemo(() => {
    if (!instanceData?.coords || instanceData.coords.length === 0) return [];

    const { width: W, height: H } = canvasSize;
    const coords = instanceData.coords;
    const xs = coords.map((c) => c[0]);
    const ys = coords.map((c) => c[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const PAD = 28;
    const rangeX = maxX - minX || 1;
    const rangeY = maxY - minY || 1;
    const sc = Math.min((W - 2 * PAD) / rangeX, (H - 2 * PAD) / rangeY);
    const offsetX = (W - rangeX * sc) / 2;
    const offsetY = (H - rangeY * sc) / 2;

    return coords.map(([cx, cy], i) => ({
      idx: i,
      sx: offsetX + (cx - minX) * sc,
      sy: H - offsetY - (cy - minY) * sc, // flip Y so up is up
      demand: instanceData.demands?.[i] ?? 0,
      coord: [cx, cy] as [number, number],
    }));
  }, [instanceData, canvasSize]);

  const routes = run?.routes ?? [];

  const nodeRoutes = useMemo(() => {
    const map = new Map<number, number[]>();
    routes.forEach((route, ri) => {
      for (const stop of route) {
        const arr = map.get(stop);
        if (arr) {
          if (!arr.includes(ri)) arr.push(ri);
        } else {
          map.set(stop, [ri]);
        }
      }
    });
    return map;
  }, [routes]);

  /* ── Zoom & Pan handlers ─────────────────────────────────── */
  const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

  const zoomAtPoint = (nextZoomRaw: number, cx: number, cy: number) => {
    const nextZoom = clampZoom(nextZoomRaw);
    setPan((prevPan) => {
      const ratio = nextZoom / zoom;
      return {
        x: cx - (cx - prevPan.x) * ratio,
        y: cy - (cy - prevPan.y) * ratio,
      };
    });
    setZoom(nextZoom);
  };

  const handleZoomIn = () => {
    zoomAtPoint(zoom * 1.25, canvasSize.width / 2, canvasSize.height / 2);
  };

  const handleZoomOut = () => {
    zoomAtPoint(zoom / 1.25, canvasSize.width / 2, canvasSize.height / 2);
  };

  const handleRecenter = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  /* ── no data guard ────────────────────────────────────────── */
  if (!run || !instanceData) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">
        Run a solver to display routes
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">
        No coordinate data available for this instance
      </div>
    );
  }

  const inspectedIdx = hoveredNode ?? selectedNode;
  const inspected = inspectedIdx !== null ? nodes[inspectedIdx] ?? null : null;

  const activeRouteSummary =
    activeRoute !== null && routes[activeRoute]
      ? (() => {
          const stops = routes[activeRoute].filter((idx) => idx !== 0);
          const load = stops.reduce((acc, idx) => acc + (nodes[idx]?.demand ?? 0), 0);
          return {
            customers: stops.length,
            load,
            capacity: instanceData.capacity,
          };
        })()
      : null;

  const invScale = 1 / Math.sqrt(zoom);

  return (
    <div className="h-full w-full flex flex-col gap-2 overflow-hidden">
      {/* ── Route legend / selector ───────────────────────────── */}
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-1">
        <button
          type="button"
          onClick={() => setActiveRoute(null)}
          className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
            activeRoute === null
              ? "bg-foreground text-card border-foreground"
              : "bg-card text-muted-foreground border-border hover:border-foreground/40"
          }`}
        >
          All
        </button>
        {routes.map((_, i) => (
          <button
            type="button"
            key={i}
            onClick={() => setActiveRoute(activeRoute === i ? null : i)}
            className="text-[10px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer"
            style={{
              background: activeRoute === i ? ROUTE_COLORS[i % ROUTE_COLORS.length] : "white",
              color: activeRoute === i ? "white" : ROUTE_COLORS[i % ROUTE_COLORS.length],
              borderColor: ROUTE_COLORS[i % ROUTE_COLORS.length],
            }}
          >
            R{i + 1}
          </button>
        ))}
      </div>

      {/* ── Interactive SVG Canvas with 50% opacity grid ─────── */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-0 w-full rounded-lg border border-border/70 bg-background/40 overflow-hidden"
      >
        {/* Zoom & Recenter controls */}
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 rounded-md border border-border bg-card/90 px-1.5 py-1 shadow-xs backdrop-blur-xs">
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            title="Zoom out"
            className="p-1 rounded hover:bg-muted text-foreground cursor-pointer disabled:opacity-40"
            disabled={zoom <= MIN_ZOOM}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[38px] text-center font-mono text-[10px] text-muted-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            title="Zoom in"
            className="p-1 rounded hover:bg-muted text-foreground cursor-pointer disabled:opacity-40"
            disabled={zoom >= MAX_ZOOM}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <div className="h-3.5 w-px bg-border mx-0.5" />
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Recenter graph"
            title="Recenter graph"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted text-[10px] font-medium text-foreground cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Recenter
          </button>
        </div>

        <svg
          width={canvasSize.width}
          height={canvasSize.height}
          viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
          className="h-full w-full select-none cursor-grab active:cursor-grabbing"
          onWheel={(e) => {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = e.clientX - rect.left;
            const cy = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            zoomAtPoint(zoom * factor, cx, cy);
          }}
          onPointerDown={(e) => {
            dragRef.current = {
              dragging: true,
              moved: false,
              startX: e.clientX,
              startY: e.clientY,
              originX: pan.x,
              originY: pan.y,
            };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.dragging) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
              dragRef.current.moved = true;
            }
            setPan({
              x: dragRef.current.originX + dx,
              y: dragRef.current.originY + dy,
            });
          }}
          onPointerUp={() => {
            if (!dragRef.current.moved) {
              setSelectedNode(null);
            }
            dragRef.current.dragging = false;
          }}
          onPointerLeave={() => {
            dragRef.current.dragging = false;
          }}
        >
          {/* 50% opacity background grid */}
          <defs>
            <pattern
              id="route-grid-pattern"
              width={24}
              height={24}
              patternUnits="userSpaceOnUse"
              patternTransform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
            >
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="#cbd5e1"
                strokeWidth={0.8 / zoom}
                strokeOpacity={0.5}
              />
            </pattern>
          </defs>
          <rect
            width={canvasSize.width}
            height={canvasSize.height}
            fill="url(#route-grid-pattern)"
          />

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Route edges */}
            {routes.map((route, ri) => {
              const show = activeRoute === null || activeRoute === ri;
              const color = ROUTE_COLORS[ri % ROUTE_COLORS.length];
              const opacity = activeRoute === null ? 0.65 : show ? 1 : 0.08;
              const width = (show && activeRoute !== null ? 2.5 : 1.4) * invScale;

              const pts = route
                .filter((idx) => idx < nodes.length)
                .map((idx) => `${nodes[idx].sx},${nodes[idx].sy}`)
                .join(" ");

              return (
                <polyline
                  key={`route-${ri}`}
                  points={pts}
                  fill="none"
                  stroke={color}
                  strokeWidth={width}
                  strokeOpacity={opacity}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              );
            })}

            {/* Customer & Depot nodes */}
            {nodes.map((n) => {
              const isDepot = n.idx === 0;
              const isSelected = selectedNode === n.idx;
              const isHovered = hoveredNode === n.idx;
              const inActiveRoute =
                activeRoute !== null && routes[activeRoute]?.includes(n.idx);
              const dimmed = activeRoute !== null && !inActiveRoute && !isDepot && !isSelected;

              const baseR = (isDepot ? 6.5 : 4) * invScale;
              const r = (isSelected || isHovered ? baseR * 1.45 : baseR);

              return (
                <g key={n.idx}>
                  {(isSelected || isHovered) && (
                    <circle
                      cx={n.sx}
                      cy={n.sy}
                      r={r + 3 * invScale}
                      fill="none"
                      stroke={isDepot ? "#ef4444" : "#0f172a"}
                      strokeWidth={1.5 * invScale}
                      strokeOpacity={0.55}
                      pointerEvents="none"
                    />
                  )}
                  <circle
                    cx={n.sx}
                    cy={n.sy}
                    r={r}
                    fill={isDepot ? "#ef4444" : isSelected ? "#0f172a" : dimmed ? "#cbd5e1" : "#3973b9"}
                    stroke={isDepot || isSelected ? "#fff" : "none"}
                    strokeWidth={(isDepot || isSelected ? 1.8 : 0) * invScale}
                    opacity={dimmed ? 0.3 : 1}
                    className="cursor-pointer"
                    aria-label={
                      isDepot
                        ? `Depot, demand ${n.demand}, coords ${n.coord[0]}, ${n.coord[1]}`
                        : `Customer ${n.idx}, demand ${n.demand}, coords ${n.coord[0]}, ${n.coord[1]}`
                    }
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseEnter={() => setHoveredNode(n.idx)}
                    onMouseLeave={() => setHoveredNode((prev) => (prev === n.idx ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNode((prev) => (prev === n.idx ? null : n.idx));
                    }}
                  />
                </g>
              );
            })}

            {/* Depot label */}
            {nodes.length > 0 && (
              <text
                x={nodes[0].sx}
                y={nodes[0].sy - 11 * invScale}
                textAnchor="middle"
                fontSize={10 * invScale}
                fontWeight={700}
                fill="#ef4444"
                pointerEvents="none"
              >
                Depot
              </text>
            )}
          </g>

          {/* Tooltip in screen space so it never clips */}
          {inspected && (
            <NodeTooltip
              x={inspected.sx * zoom + pan.x}
              y={inspected.sy * zoom + pan.y}
              canvasW={canvasSize.width}
              canvasH={canvasSize.height}
              nodeIdx={inspected.idx}
              demand={inspected.demand}
              coord={inspected.coord}
              routeIndices={nodeRoutes.get(inspected.idx) ?? []}
            />
          )}
        </svg>
      </div>

      {/* ── Interactive node / route status bar ─────────────────── */}
      <div className="shrink-0 flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
        {inspected ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-foreground">
            <span className="font-semibold">
              {inspected.idx === 0 ? "Depot (0)" : `Customer ${inspected.idx}`}
            </span>
            <span>
              Demand: <strong>{inspected.demand}</strong>
            </span>
            <span className="font-mono text-[10px]">
              Coords: ({inspected.coord[0]}, {inspected.coord[1]})
            </span>
            {selectedNode !== null && (
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                className="text-[10px] text-primary hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        ) : activeRouteSummary ? (
          <div>
            <span className="font-semibold text-foreground">R{activeRoute! + 1}</span>
            {" · "}
            {activeRouteSummary.customers} customers · Load {activeRouteSummary.load}/
            {activeRouteSummary.capacity}
          </div>
        ) : (
          <span>Scroll or use +/− to zoom · drag to pan · hover/click nodes to inspect</span>
        )}
      </div>
    </div>
  );
}
