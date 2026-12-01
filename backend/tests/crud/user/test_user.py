from datetime import datetime
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.user.refresh_token import refresh_token_crud
from app.crud.user.user import user_crud


async def test_no_key_lock_lets_a_refresh_token_of_the_user_in(
    db_transaction: AsyncSession, other_db_transaction: AsyncSession, account_owner_id: UUID
):
    # arrange
    await user_crud.get_no_key_locked(db=db_transaction, user_id=account_owner_id)
    await other_db_transaction.execute(text("SET LOCAL lock_timeout = '1s'"))

    # act
    refresh_token = await refresh_token_crud.create(
        db=other_db_transaction,
        obj_in={
            "user_id": account_owner_id,
            "token_hash": "a" * 64,
            "family_id": uuid4(),
            "expires_at": datetime(2030, 1, 1),
        },
    )

    # assert
    assert refresh_token.user_id == account_owner_id


async def test_no_key_lock_waits_for_another_no_key_lock(
    db_transaction: AsyncSession, other_db_transaction: AsyncSession, account_owner_id: UUID
):
    # arrange
    await user_crud.get_no_key_locked(db=db_transaction, user_id=account_owner_id)
    await other_db_transaction.execute(text("SET LOCAL lock_timeout = '1s'"))

    # act / assert
    with pytest.raises(DBAPIError, match="lock timeout"):
        await user_crud.get_no_key_locked(db=other_db_transaction, user_id=account_owner_id)

    await other_db_transaction.rollback()


async def test_locked_users_hold_back_a_refresh_token_of_the_user(
    db_transaction: AsyncSession, other_db_transaction: AsyncSession, account_owner_id: UUID
):
    # arrange
    await user_crud.get_locked_by_ids(db=db_transaction, ids=[account_owner_id])
    await other_db_transaction.execute(text("SET LOCAL lock_timeout = '1s'"))

    # act / assert
    with pytest.raises(DBAPIError, match="lock timeout"):
        await refresh_token_crud.create(
            db=other_db_transaction,
            obj_in={
                "user_id": account_owner_id,
                "token_hash": "a" * 64,
                "family_id": uuid4(),
                "expires_at": datetime(2030, 1, 1),
            },
        )

    await other_db_transaction.rollback()
