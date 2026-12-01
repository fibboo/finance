import asyncio
from collections.abc import Callable, Coroutine
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from functools import partial
from multiprocessing import get_context
from typing import Any
from uuid import UUID

from app.configs.logging_settings import get_logger
from app.services.accounting import transaction_import_service

logger = get_logger(logger_name=__name__)

ImportRun = Callable[..., Coroutine[Any, Any, None]]


def _start_worker() -> ProcessPoolExecutor:
    worker = ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn"), max_tasks_per_child=1)
    return worker


_worker: ProcessPoolExecutor = _start_worker()


async def run_in_worker(*, run: ImportRun, import_id: UUID) -> None:
    global _worker

    worker: ProcessPoolExecutor = _worker
    loop = asyncio.get_running_loop()
    try:
        await loop.run_in_executor(worker, partial(_run, run=run, import_id=import_id))
    except BrokenProcessPool:
        logger.error(f"Transaction import worker stopped during the {run.__name__} of import `{import_id}`")
        if _worker is worker:
            worker.shutdown(wait=False)
            _worker = _start_worker()

        await transaction_import_service.recover_interrupted(import_id=import_id)


def stop_worker() -> None:
    _worker.terminate_workers()


def _run(*, run: ImportRun, import_id: UUID) -> None:
    asyncio.run(run(import_id=import_id))
