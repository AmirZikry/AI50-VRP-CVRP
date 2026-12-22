import threading, time, uuid
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from main import _run_jobs

JOB_TTL_SECONDS = 3600
FINAL = ("done", "failed", "cancelled")

class JobAlreadyRunning(Exception):
    def __init__(self, job_id): self.job_id = job_id

@dataclass
class Job:
    id: str
    total: int
    executor: ProcessPoolExecutor
    status: str = "running"
    rows: list = field(default_factory=list)
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    cancel_event: threading.Event = field(default_factory=threading.Event)

class JobManager:
    def __init__(self):
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def submit(self, prepared, total) -> Job:
        with self._lock:
            for j in self._jobs.values():
                if j.status == "running":
                    raise JobAlreadyRunning(j.id)
            self._purge_old()
            job = Job(id=uuid.uuid4().hex, total=total, executor=ProcessPoolExecutor())
            self._jobs[job.id] = job
        threading.Thread(target=self._run, args=(job, prepared), daemon=True).start()
        return job

    def get(self, job_id) -> Job | None:
        return self._jobs.get(job_id)

    def cancel(self, job_id) -> Job | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or job.status in FINAL:
                return job
            job.cancel_event.set()
            job.status = "cancelled"
        ex = job.executor
        procs = list((ex._processes or {}).values())    
        ex.shutdown(wait=False, cancel_futures=True)    
        for p in procs:
            p.terminate()                               
        return job                                           

    def _run(self, job: Job, prepared):
        try:
            for row in _run_jobs(*prepared, executor=job.executor):
                if job.cancel_event.is_set():
                    break
                job.rows.append(row)                          
            job.status = "cancelled" if job.cancel_event.is_set() else "done"
        except Exception as e:                                 
            if job.cancel_event.is_set():
                job.status = "cancelled"
            else:
                job.status, job.error = "failed", str(e)
        finally:
            job.executor.shutdown(wait=False, cancel_futures=True)

    def _purge_old(self):                                      
        cutoff = time.time() - JOB_TTL_SECONDS
        for jid in [j for j, job in self._jobs.items()
                    if job.created_at < cutoff and job.status in FINAL]:
            del self._jobs[jid]

job_manager = JobManager()