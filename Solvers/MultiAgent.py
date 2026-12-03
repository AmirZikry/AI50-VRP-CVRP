import asyncio
import json
from pathlib import Path
import websockets

from Models.Routes import Route 
from Models.Solution import Solution 
from Solvers.BaseSolver import BaseVRPSolver

BASE_DIR = Path(__file__).resolve().parent.parent

class MultiAgentSolver(BaseVRPSolver):
    def __init__(self, instance, instance_path: str | Path | None = None, ws_uri: str = "ws://localhost:8765"):
        super().__init__(instance)
        self.instance_path = instance_path
        self.ws_uri = ws_uri

    async def _query_sarl(self, full_path: str) -> dict:
        async with websockets.connect(self.ws_uri) as ws:
            await ws.send(full_path)
            raw_response = await ws.recv()
        return json.loads(raw_response)

    def solve(self) -> Solution:
        inst = self.instance
        instanceName = inst.name
        raw_path = BASE_DIR / "DataCVRP" / "instances" / f"{instanceName}.vrp"
        if raw_path is None:
            raise ValueError("Pass instance_path or store the .vrp path on self.instance.")

        full_path = str(Path(raw_path).resolve())
        data = asyncio.run(self._query_sarl(full_path))

        if data.get("status") != "ok":
            raise RuntimeError(f"Error from SARL: {data.get('message')}")

        routes: list[Route] = []
        for r in data["routes"]:
            route = Route(inst.capacity, inst.depot)
            for node_str in r["path"]:
                node = int(node_str)
                if node == inst.depot:
                    continue
                route.addStop(node, inst.demands[node])
            route.close()
            routes.append(route)

        return Solution(routes=routes, dist_matrix=inst.edge_weights)