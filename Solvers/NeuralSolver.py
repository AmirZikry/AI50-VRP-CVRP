"""Neural CVRP solver: an RL4CO Attention Model, trained with reinforcement learning.

How it was trained (see the training notebooks):
    Variant A: 100-customer random instances, then
    Variant C: fine-tuned on the XML100 *training* families (never on the test families).
The weights are stored in  Solvers/weights/neural_cvrp_C.pt  (about 2.8 MB).

How it solves an instance:
    1. Rescale the coordinates into the unit square and divide the demands by the capacity
       (that is the format the network was trained on).
    2. Let the network build tours. samples == 1 -> "greedy" (one deterministic tour, ~0.05 s);
       samples > 1 -> "sampling" (draw that many random tours following the network's
       probabilities and keep the best one).
    3. Cut the tour into routes wherever it returns to the depot.

torch / rl4co are imported only when solve() runs (a "lazy import"), so the rest of the
project still works on a machine where they are not installed, and creating this solver
object is instant.
"""
from pathlib import Path
import warnings

import numpy as np

from Models.Routes import Route
from Models.Solution import Solution
from Solvers.BaseSolver import BaseVRPSolver

DEFAULT_WEIGHTS = Path(__file__).resolve().parent / "weights" / "neural_cvrp_C.pt"

# One loaded network per (weights file, device) and per Python process: loading takes a
# few seconds, so a worker process that solves several instances loads it only once.
_MODEL_CACHE = {}


def _load_model(weights_path, device):
    key = (str(weights_path), device)
    if key not in _MODEL_CACHE:
        import torch                                   # lazy imports, see the module docstring
        from rl4co.envs.routing import CVRPEnv
        from rl4co.models import AttentionModel

        saved = torch.load(weights_path, map_location="cpu", weights_only=True)
        model = AttentionModel(CVRPEnv(), baseline="rollout")
        model.policy.load_state_dict(saved["state_dict"])
        _MODEL_CACHE[key] = (model.to(device).eval(), CVRPEnv())
    return _MODEL_CACHE[key]


class NeuralSolver(BaseVRPSolver):
    """samples=1280 reproduces the benchmark numbers; samples=1 is the fast greedy version."""

    def __init__(self, instance, samples: int = 1280, seed: int = 1234, device: str = "cpu",
                 weights_path=None, chunk: int = 256, threads: int = 1):
        super().__init__(instance)
        self.samples = int(samples)
        self.seed = int(seed)
        self.device = device            # "cpu" (safe inside worker processes), "cuda", or "auto"
        self.weights_path = Path(weights_path) if weights_path else DEFAULT_WEIGHTS
        self.chunk = int(chunk)         # how many sampled tours are built at once (memory)
        # How many CPU threads torch may use inside this process. With the default (all cores),
        # several worker processes running at once (GA, Ant Colony, ...) fight for the cores and
        # torch slows down a lot (measured: 11 s alone -> 63 s next to another solver, on 2 cores).
        # 1 thread is slower alone (about 14 s instead of 6.5 s) but stays stable. None = torch default.
        self.threads = threads

    # ------------------------------------------------------------------ public API
    def solve(self) -> Solution:
        inst = self.instance
        if inst.node_coords is None:
            raise ValueError("NeuralSolver needs node coordinates (instance.node_coords).")
        if inst.depot != 0:
            raise ValueError("NeuralSolver assumes the depot is node 0.")
        if inst.dimension - 1 != 100:
            warnings.warn("The network was trained on 100-customer instances; "
                          f"this one has {inst.dimension - 1}, so quality is untested.")
        customer_routes = self._decode()
        return self._to_solution(customer_routes)

    # ------------------------------------------------------------------ internals
    def _decode(self):
        import torch
        from tensordict import TensorDict

        if self.threads:
            torch.set_num_threads(int(self.threads))
        device = "cuda" if (self.device == "auto" and torch.cuda.is_available()) else \
                 ("cpu" if self.device == "auto" else self.device)
        model, env = _load_model(self.weights_path, device)
        inst = self.instance

        coords = np.asarray(inst.node_coords, dtype=np.float64)
        demand = np.asarray(inst.demands, dtype=np.float64)
        capacity = float(inst.capacity)
        lo = coords.min(axis=0)
        unit = (coords - lo) / float((coords - lo).max())       # unit square, same shape

        def make_batch(k):
            td = TensorDict({
                "locs": torch.tensor(unit[1:], dtype=torch.float32).repeat(k, 1, 1),
                "depot": torch.tensor(unit[0], dtype=torch.float32).repeat(k, 1),
                "demand": torch.tensor(demand[1:] / capacity, dtype=torch.float32).repeat(k, 1),
                "capacity": torch.full((k, 1), capacity),
            }, batch_size=[k]).to(device)
            return env.reset(td)

        torch.manual_seed(self.seed)
        with torch.no_grad():                                    # no training bookkeeping
            if self.samples <= 1:
                out = model.policy(make_batch(1), env, decode_type="greedy", return_actions=True)
                actions = out["actions"][0].tolist()
            else:
                best_reward, actions = -float("inf"), None
                for start in range(0, self.samples, self.chunk):
                    k = min(self.chunk, self.samples - start)
                    out = model.policy(make_batch(k), env, decode_type="sampling", return_actions=True)
                    i = int(out["reward"].argmax())
                    if float(out["reward"][i]) > best_reward:
                        best_reward, actions = float(out["reward"][i]), out["actions"][i].tolist()

        routes, current = [], []
        for node in actions:                                     # node 0 = back at the depot
            if node == 0:
                if current:
                    routes.append(current)
                current = []
            else:
                current.append(int(node))
        if current:
            routes.append(current)
        return routes

    def _to_solution(self, customer_routes) -> Solution:
        inst = self.instance
        visited = sorted(c for r in customer_routes for c in r)
        if visited != list(range(1, inst.dimension)):            # every customer exactly once
            raise RuntimeError("The network returned an incomplete or duplicated tour.")
        routes = []
        for customers in customer_routes:
            route = Route(inst.capacity, inst.depot)
            for c in customers:
                route.addStop(c, inst.demands[c])
            route.close()
            routes.append(route)
        return Solution(routes=routes, dist_matrix=inst.edge_weights)
