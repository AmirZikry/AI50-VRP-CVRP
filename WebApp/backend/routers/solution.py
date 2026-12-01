# to import the benchmark runner
import sys
from pathlib import Path

root_dir = Path(__file__).resolve().parent.parent.parent.parent
if str(root_dir) not in sys.path:
    sys.path.append(str(root_dir))

from fastapi import APIRouter, HTTPException,status
from fastapi.responses import Response
from ..schemas.solutionSchema import ExportExcelRequest
from ..schemas.benchmarkSchema import BenchmarkRequest
from ..service.export import build_excel_bytes
from ..service.jobs import job_manager, JobAlreadyRunning
from main import getInstanceInfo, prepare_job

router=APIRouter(prefix="/solutions", tags=["Solution"])

@router.post("/export-excel")
def export_excel_endpoint(req: ExportExcelRequest):
    try:
        instance, best_cost = getInstanceInfo(req.instanceName)
    except FileNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    xlsx_bytes = build_excel_bytes(req.results, instance, best_cost)
    filename = f"benchmark_{req.instanceName}.xlsx"

    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

# Job id and Cancellation :
@router.post("/", status_code=status.HTTP_202_ACCEPTED)
def create_solution_job(req: BenchmarkRequest, response: Response):
    try:
        prepared = prepare_job(req.instanceName, req.solvers, req.optimizer)   # raises 404 / 400 like today
    except FileNotFoundError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(e))
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(e))
    total = len(prepared.solver_names) * (1 + len(prepared.optimizer_names))
    try:
        job = job_manager.submit(prepared, total)
    except JobAlreadyRunning as e:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            detail={"message": "A run is already in progress", "job_id": e.job_id})
    response.headers["Location"] = f"/solutions/{job.id}"
    return {"job_id": job.id, "status": job.status, "total": total}

@router.get("/{job_id}")
def get_solution_job(job_id: str):
    job = job_manager.get(job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Unknown job")
    return {"job_id": job.id, "status": job.status, "rows": list(job.rows),
            "done": len(job.rows), "total": job.total, "error": job.error}

@router.delete("/{job_id}")
def cancel_solution_job(job_id: str):
    job = job_manager.cancel(job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Unknown job")
    return {"job_id": job.id, "status": job.status}


    #TODO Stream Response send answer when done