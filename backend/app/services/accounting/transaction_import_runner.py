import asyncio
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from enum import StrEnum
from functools import partial
from multiprocessing import get_context
from uuid import UUID

from app.configs.logging_settings import get_logger
from app.services.accounting import transaction_import_service

logger = get_logger(logger_name=__name__)


class ImportRun(StrEnum):
    PREVIEW = "PREVIEW"
    APPLY = "APPLY"


def _start_worker() -> ProcessPoolExecutor:
    worker = ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn"), max_tasks_per_child=1)
    return worker


_worker: ProcessPoolExecutor = _start_worker()


async def run_in_worker(*, run: ImportRun, import_id: UUID) -> None:
    global _worker

    loop = asyncio.get_running_loop()
    try:
        await loop.run_in_executor(_worker, partial(_run, run=run, import_id=import_id))
    except BrokenProcessPool:
        logger.error(f"Transaction import worker stopped during the {run} run of import `{import_id}`")
        _worker = _start_worker()


def stop_worker() -> None:
    _worker.terminate_workers()


def _run(*, run: ImportRun, import_id: UUID) -> None:
    if run == ImportRun.PREVIEW:
        asyncio.run(transaction_import_service.run_preview(import_id=import_id))
    else:
        asyncio.run(transaction_import_service.run_apply(import_id=import_id))
