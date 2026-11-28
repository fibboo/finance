from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.configs.logging_settings import get_logger
from app.crud.accounting.transaction_import import transaction_import_crud
from app.exceptions.conflict_409 import ImportInProgress

logger = get_logger(logger_name=__name__)


async def validate_no_running_import(*, db: AsyncSession, user_ids: list[UUID]) -> None:
    has_running: bool = await transaction_import_crud.has_running(db=db, user_ids=user_ids)
    if has_running:
        raise ImportInProgress(logger=logger)
