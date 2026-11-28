import pytest

from app.crud.accounting.transaction_import import transaction_import_crud
from app.crud.user.user import user_crud
from app.exceptions.conflict_409 import ImportInProgress
from app.schemas.accounting.transaction_import import TransactionImportStatus
from app.schemas.user.external_user import ProviderType
from app.schemas.user.user import UserCreate
from app.services.accounting.import_guard_service import validate_no_running_import


@pytest.mark.parametrize(
    ("status", "is_own_import", "is_refused"),
    [
        (TransactionImportStatus.PREVIEWING, True, True),
        (TransactionImportStatus.PREVIEWING, False, False),
        (TransactionImportStatus.REVIEW, True, False),
        (TransactionImportStatus.CANCELLED, True, False),
    ],
)
async def test_validate_no_running_import_refuses_a_user_with_a_running_import(
    db, import_user_id, status, is_own_import, is_refused
):
    # arrange
    other_user = await user_crud.create(
        db=db, commit=True, obj_in=UserCreate(username="other-importer", registration_provider=ProviderType.TELEGRAM)
    )
    await transaction_import_crud.create(
        db=db,
        commit=True,
        obj_in={
            "user_id": import_user_id if is_own_import else other_user.id,
            "status": status,
            "file_name": "bank.csv",
            "file_format": "CSV",
            "file_hash": "a" * 64,
            "ignored_columns": [],
        },
    )

    if is_refused:
        # act / assert
        with pytest.raises(ImportInProgress):
            await validate_no_running_import(db=db, user_ids=[import_user_id])

        return

    # act
    await validate_no_running_import(db=db, user_ids=[import_user_id])
