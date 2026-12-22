import time
import copy
import vrplib
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from itertools import product
from typing import Any, NamedTuple 

from pathlib import Path
import os

from Utils.dataLoader import load_instance
from Utils.evaluator import evaluate_solution

# Construction / Metaheuristic Solvers
from Solvers.NearestNeighbor import NearestNeighborSolver
from Solvers.CheapestInsertion import CheapestInsertionSolver
from Solvers.ClarkeWright import ClarkeWrightSolver
from Solvers.GeneticAlgo import GeneticAlgorithmSolver 
from Solvers.AntColony import AntColonySolver
from Solvers.MultiAgent import MultiAgentSolver
from Solvers.NeuralSolver import NeuralSolver

# Post-Optimization Metaheuristics
from Optimizer.SimAnneal import Simulated_Annealing
from Optimizer.TabuSearch import Tabu_Search

# Run Parallel Executions
from concurrent.futures import ProcessPoolExecutor,as_completed

# BASE_DIR points to the root 'Vrp' folder where DataCVRP resides
BASE_DIR = Path(__file__).resolve().parent

DEFAULT_INSTANCE = "XML100_1111_01"
EXCEL_NAME= "cvrp_benchmark_results.xlsx"

SOLVER_NAMES = [
    "Nearest Neighbor",
    "Cheapest Insertion",
    "Clarke-Wright",
    "Genetic Algorithm",
    "Ant Colony",
    "Multi Agent",
    "Neural (RL4CO)"
]

OPTIMIZER_NAMES = [
    "Simulated Annealing",
    "Tabu Search",
]

depot = ["1", "2", "3"] 
customers = ["1", "2", "3"]
demands = ["1", "3", "5"]
routes_length = ["1", "4", "6"]
number = "01"

class Prepared(NamedTuple):
    instance: Any
    best_cost: float
    solver_names: list[str]
    optimizer_names: list[str]

def get_instances():
    name_instances = {Path(f).stem for f in os.listdir(f"{BASE_DIR}/DataCVRP/instances")}
    grid = [f"XML100_{a}{b}{c}{d}_{number}"
        for a,b,c,d in product(depot,customers,demands,routes_length)]
    return [name for name in grid if name in name_instances]

def getInstanceInfo(instanceName:str):
    instance_path = BASE_DIR / "DataCVRP" / "instances" / f"{instanceName}.vrp"
    solution_path = BASE_DIR / "DataCVRP" / "solutions" / f"{instanceName}.sol"
    instance = load_instance(instance_path, is_local=True)
    best_cost = vrplib.read_solution(solution_path)["cost"]
    return instance,best_cost

def get_solvers(instance):
    """defining all solvers."""
    return {
        "Nearest Neighbor":NearestNeighborSolver(instance),
        "Cheapest Insertion":CheapestInsertionSolver(instance),
        "Clarke-Wright":ClarkeWrightSolver(instance),
        "Genetic Algorithm":GeneticAlgorithmSolver(instance, pop_size=100, generations=200, seed=42),
        "Ant Colony":AntColonySolver(instance, num_ants=50, num_iterations=100, alpha=0.95, beta=0.45, rho=0.3, Q=0.5),
        "Multi Agent":MultiAgentSolver(instance),
        "Neural (RL4CO)": NeuralSolver(instance)
    }

def get_optimizers():
    """defining all post-optimizers."""
    return {
        "Simulated Annealing": lambda sol: Simulated_Annealing(sol),
        "Tabu Search": lambda sol: Tabu_Search(sol, tabu_tenure=10, max_iterations=500),
    }

def build_solver(solver_name: str, instance):
    solvers = {
        "Nearest Neighbor": NearestNeighborSolver(instance),
        "Cheapest Insertion": CheapestInsertionSolver(instance),
        "Clarke-Wright": ClarkeWrightSolver(instance),
        "Genetic Algorithm": GeneticAlgorithmSolver(instance, pop_size=100, generations=200, seed=42),
        "Ant Colony": AntColonySolver(instance, num_ants=50, num_iterations=100, alpha=0.95, beta=0.45, rho=0.3, Q=0.5),
        "Multi Agent":MultiAgentSolver(instance),
        "Neural (RL4CO)": NeuralSolver(instance)
    }
    return solvers[solver_name]

def build_optimizer(opt_name: str, init_sol):
    sol_copy = copy.deepcopy(init_sol)
    if opt_name == "Simulated Annealing":
        return Simulated_Annealing(sol_copy)
    elif opt_name == "Tabu Search":
        return Tabu_Search(sol_copy, tabu_tenure=10, max_iterations=500)
    raise ValueError(f"Unknown optimizer: {opt_name}")

def list_options():
    """Names the frontend can show in its dropdowns."""
    return {
        "instances" : get_instances(),
        "solvers": SOLVER_NAMES,      
        "optimizers": OPTIMIZER_NAMES,
    }

def export_to_excel(results, instance, best_cost, output_file="benchmark_results.xlsx"):
    """Creates a formatted Excel workbook."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Benchmark Results"
    ws.views.sheetView[0].showGridLines = True

    # Styling definitions
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid") 
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")   
    header_font = Font(name="Segoe UI", size=11, bold=True, color="FFFFFF")
    data_font = Font(name="Segoe UI", size=10, color="0F172A")
    title_font = Font(name="Segoe UI", size=15, bold=True, color="1E293B")
    subtitle_font = Font(name="Segoe UI", size=10, italic=True, color="64748B")

    thin_border = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='thin', color='CBD5E1')
    )

    # Title block
    ws.merge_cells("A1:G1")
    ws["A1"] = f"CVRP Benchmark Report: {instance.name}"
    ws["A1"].font = title_font

    ws["A2"] = f"Dimension: {instance.dimension - 1} customers | Vehicle Capacity: {instance.capacity} | Best-Known Cost: {best_cost}"
    ws["A2"].font = subtitle_font

    headers = [
        "Config Type",
        "Base Solver",
        "Optimizer",
        "Total Cost",
        "Optimality Gap",
        "Runtime (s)",
        "Valid"
    ]

    # Write headers
    row_idx = 4
    for col_idx, header in enumerate(headers, 1):
        cell = ws.cell(row=row_idx, column=col_idx, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="center" if col_idx > 3 else "left", vertical="center")
    ws.row_dimensions[row_idx].height = 26

    # Write data rows
    for item in results:
        row_idx += 1
        row_cells = [
            ws.cell(row=row_idx, column=1, value=item["Config Type"]),
            ws.cell(row=row_idx, column=2, value=item["Base Solver"]),
            ws.cell(row=row_idx, column=3, value=item["Optimizer"]),
            ws.cell(row=row_idx, column=4, value=item["Total Cost"]),
            ws.cell(row=row_idx, column=5, value=item["Optimality Gap"]),
            ws.cell(row=row_idx, column=6, value=item["Runtime (s)"]),
            ws.cell(row=row_idx, column=7, value=item["Feasible / Valid"]),
        ]

        is_even = (row_idx % 2 == 0)
        for c_idx, cell in enumerate(row_cells, 1):
            cell.font = data_font
            cell.border = thin_border
            if is_even:
                cell.fill = zebra_fill

            # Alignments & formats
            if c_idx in (1, 2, 3):
                cell.alignment = Alignment(horizontal="left", vertical="center")
            elif c_idx == 4:
                cell.alignment = Alignment(horizontal="right", vertical="center")
                if isinstance(cell.value, (int, float)):
                    cell.number_format = "#,##0.00"
            elif c_idx == 5:
                cell.alignment = Alignment(horizontal="right", vertical="center")
                if isinstance(cell.value, (int, float)):
                    cell.number_format = "+0.00%;-0.00%;0.00%"
            elif c_idx == 6:
                cell.alignment = Alignment(horizontal="right", vertical="center")
                if isinstance(cell.value, (int, float)):
                    cell.number_format = "0.000"
            else:
                cell.alignment = Alignment(horizontal="center", vertical="center")

    # Dynamic column widths
    for col in ws.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = max(max_len + 4, 15)

    wb.save(output_file)
    print(f"\n[OK] Results successfully exported to '{output_file}'")

def result_to_json(results, instance, best_cost):
    """JSON version of the results"""
    rows = []
    for r in results:
        failed = r["Total Cost"] == "Error"
        rows.append({
            "config_type": r["Config Type"],
            "solver": r["Base Solver"],
            "optimizer": r["Optimizer"],
            "total_cost": None if failed else r["Total Cost"],
            "gap": None if failed else r["Optimality Gap"],
            "runtime_s": r["Runtime (s)"],
            "valid": r["Feasible / Valid"],
            "error": r["Feasible / Valid"] if failed else None,
        })
    return {
        "instance": {
            "name": instance.name,
            "customers": instance.dimension - 1,
            "capacity": instance.capacity,
        },
        "best_known_cost": best_cost,
        "results": rows,
    }

def _resolve(selection, available_names, kind, none_means_all=True):
    """Resolve None / 'None' / [] / 'all' / str / list into a validated list of names."""
    if selection is None or selection == [] or (isinstance(selection, str) and selection.strip().lower() == "none"):
        return list(available_names) if none_means_all else []
    if isinstance(selection, str) and selection.strip().lower() == "all":
        return list(available_names)

    names = [selection] if isinstance(selection, str) else list(selection)
    unknown = [n for n in names if n not in available_names]
    if unknown:
        raise ValueError(f"Unknown {kind}(s): {unknown}. Available: {list(available_names)}")
    return names

SOLVER_TYPES = {
    "Nearest Neighbor" : "Heuristic",
    "Cheapest Insertion" : "Heuristic",
    "Clarke-Wright" : "Heuristic",
    "Genetic Algorithm" : "Metaheuristic",
    "Ant Colony" : "Metaheuristic",
    "Multi Agent" : "Multi-Agent",
    "Neural (RL4CO)" : "Neural"
    }

def _format_history(history, max_points: int = 200):
    if not history:
        return []
    n = len(history)
    if n <= max_points:
        indices = range(n)
    else:
        step = (n - 1) / (max_points - 1)
        indices = [round(i * step) for i in range(max_points)]
    return [{"t": i + 1, "cost": round(float(history[i]), 2)} for i in indices]

def _make_row(config_type, solver_name, opt_name, instance, sol, best_cost, runtime, history=None):
    ev = evaluate_solution(instance, sol, best_known_cost=best_cost)
    return {
        "type": "Hybrid" if config_type == "Hybrid" else SOLVER_TYPES.get(solver_name, "Heuristic"),
        "solver": solver_name,
        "optimizer": None if opt_name in (None, "None") else opt_name,
        "cost": float(ev.total_cost),
        "gap": round(float(ev.gap_to_best_known), 4),           
        "vehicles": int(ev.num_vehicles),
        "valid": bool(ev.is_valid),
        "runtime": round(runtime, 3),
        "routes": [[int(s) for s in r.stops] for r in sol.routes],
        "history": _format_history(history),
        "error": None,
    }

def _error_row(config_type, solver_name, opt_name, start, error):
    return {
        "type": "Hybrid" if config_type == "Hybrid" else SOLVER_TYPES.get(solver_name, "Heuristic"),
        "solver": solver_name,
        "optimizer": None if opt_name in (None, "None") else opt_name,
        "cost": None, "gap": None, "vehicles": None, "valid": False,
        "runtime": round(time.perf_counter() - start, 3),
        "routes": [], "history": [],
        "error": str(error)[:300],
    }

def _run_standalone_worker(instance, solver_name: str, best_cost: float):
    start = time.perf_counter()
    try:
        solver = build_solver(solver_name, instance)
        sol = solver.solve()
        runtime = time.perf_counter() - start
        history = getattr(solver, "history", None)
        row = _make_row("Standalone", solver_name, "None", instance, sol, best_cost, runtime, history=history)
        return solver_name, sol, row , runtime
    except Exception as e:
        row = _error_row("Standalone", solver_name, "None", start, e)
        return solver_name, None, row ,0.0

def _run_hybrid_worker(instance, solver_name: str, opt_name: str, init_sol, best_cost: float,runtime):
    start = time.perf_counter()
    try:
        optimizer = build_optimizer(opt_name, init_sol)
        opt_sol = optimizer.optimize()
        opt_runtime = time.perf_counter() - start
        total_runtime= runtime + opt_runtime
        history = getattr(optimizer, "history", None)
        return _make_row("Hybrid", solver_name, opt_name, instance, opt_sol, best_cost, total_runtime, history=history)
    except Exception as e:
        return _error_row("Hybrid", solver_name, opt_name, start, e)

def run_benchmark(
    instanceName,
    solvers="all",        # "all", one name, or a list of names
    optimizers='all',      # None = no optimizer, one name, a list, or "all"
    export_excel=False,    # True / False
    ):
    instance_path = BASE_DIR / "DataCVRP" / "instances" / f"{instanceName}.vrp"
    solution_path = BASE_DIR / "DataCVRP" / "solutions" / f"{instanceName}.sol"

    # 1. Load instance and benchmark reference
    instance = load_instance(instance_path, is_local=True)
    best_known = vrplib.read_solution(solution_path)
    best_cost = best_known["cost"]

    print(f"Loaded: {instance.name} | Customers: {instance.dimension - 1} | Capacity: {instance.capacity}")
    print(f"Best Known Cost: {best_cost}\n")

    solver_factories = get_solvers(instance)
    optimizer_factories = get_optimizers()

    solver_names= _resolve(solvers,solver_factories,"solver",none_means_all=True)
    optimizer_names= _resolve(optimizers,optimizer_factories,"optimizer",none_means_all=False)

    results=[]
    initial_solutions={}

    # --- Phase 1: selected standalone solvers ---
    for solver_name in solver_names:
        print(f" Testing {solver_name}")
        start = time.perf_counter()
        try:
            sol = solver_factories[solver_name]().solve()
            runtime = time.perf_counter() - start
            initial_solutions[solver_name] = sol
            results.append(_make_row("Standalone", solver_name, "None",
                                     instance, sol, best_cost, runtime))
        except Exception as e:
            results.append(_error_row("Standalone", solver_name, "None", start, e))

    # --- Phase 2: hybrids, only if an optimizer was chosen ---
    for solver_name, init_sol in initial_solutions.items():
        if init_sol is None:
            continue
        for opt_name in optimizer_names:
            print(f"  -> Testing {solver_name} + {opt_name}...")
            start = time.perf_counter()
            try:
                optimizer = optimizer_factories[opt_name](copy.deepcopy(init_sol))
                opt_sol = optimizer.optimize()
                runtime = time.perf_counter() - start
                results.append(_make_row("Hybrid", solver_name, opt_name,
                                         instance, opt_sol, best_cost, runtime))
            except Exception as e:
                results.append(_error_row("Hybrid", solver_name, opt_name, start, e))

    # --- Phase 3: optional Excel export ---
    if export_excel:
        export_to_excel(results, instance, best_cost)

    return result_to_json(results, instance, best_cost)

def prepare_job(instanceName, chosen_solvers=None, chosen_optimizers=None) -> Prepared:
    """Loads and validates everything. Raises FileNotFoundError / ValueError, runs nothing."""
    instance_path = BASE_DIR / "DataCVRP" / "instances" / f"{instanceName}.vrp"
    solution_path = BASE_DIR / "DataCVRP" / "solutions" / f"{instanceName}.sol"

    instance = load_instance(instance_path, is_local=True)
    best_cost = vrplib.read_solution(solution_path)["cost"]

    solver_names = _resolve(chosen_solvers, SOLVER_NAMES, "solver", none_means_all=True)
    optimizer_names = _resolve(chosen_optimizers, OPTIMIZER_NAMES, "optimizer", none_means_all=False)
    return Prepared(instance, best_cost, solver_names, optimizer_names)


def _run_jobs(instance, best_cost, solver_names, optimizer_names, executor):
    pending_futures = {}
    for s_name in solver_names:
        fut = executor.submit(_run_standalone_worker, instance, s_name, best_cost)
        pending_futures[fut] = ("standalone", s_name)

    while pending_futures:
        for fut in as_completed(list(pending_futures.keys())):
            job_type, meta = pending_futures.pop(fut)

            if job_type == "standalone":
                solver_name, init_sol, row, solver_runtime = fut.result()

                yield row
                if not optimizer_names:
                    pass
                elif init_sol is None:
                    for opt_name in optimizer_names:
                        yield _error_row("Hybrid", solver_name, opt_name, time.perf_counter(), "Base solver failed")
                else:
                    for opt_name in optimizer_names:
                        h_fut = executor.submit(_run_hybrid_worker, instance, solver_name, opt_name, init_sol, best_cost, solver_runtime)
                        pending_futures[h_fut] = ("hybrid", (solver_name, opt_name))

            elif job_type == "hybrid":
                hybrid_row = fut.result()
                yield hybrid_row

            break