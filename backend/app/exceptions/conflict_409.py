import logging
from uuid import UUID

from asyncpg import PostgresError
from sqlalchemy.exc import IntegrityError
from starlette import status

from app.configs.logging_settings import LogLevelType
from app.exceptions.base import AppBaseException
from app.models.base import Base
from app.schemas.error_response import ErrorCodeType
from app.schemas.user.external_user import ProviderType


class ConflictException(AppBaseException):
    def __init__(
        self,
        *,
        message: str,
        log_message: str,
        error_code: ErrorCodeType,
        logger: logging.Logger,
        log_level: LogLevelType,
    ):
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            message=message,
            log_message=log_message,
            logger=logger,
            log_level=log_level,
            error_code=error_code,
        )


class IntegrityException(ConflictException):
    def __init__(self, *, entity: type[Base], exception: IntegrityError, logger: logging.Logger):
        driver_error: PostgresError = exception.driver_exception
        if driver_error.constraint_name is not None:
            failed_object: str = driver_error.constraint_name
        else:
            failed_object: str = driver_error.column_name

        failed_on: str = f"{driver_error.table_name}.{failed_object}"
        super().__init__(
            message="Entity integrity error",
            log_message=f"{entity.__name__} integrity error: {driver_error.sqlstate} on {failed_on}",
            error_code=ErrorCodeType.INTEGRITY_ERROR,
            logger=logger,
            log_level=LogLevelType.ERROR,
        )


class NameAlreadyExists(ConflictException):
    def __init__(self, *, entity: type[Base], user_id: UUID, logger: logging.Logger):
        super().__init__(
            message="Name already exists",
            log_message=f"User `{user_id}` already has an active {entity.__name__} with this name",
            error_code=ErrorCodeType.NAME_ALREADY_EXISTS,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class BaseCurrencyNotSet(ConflictException):
    def __init__(self, *, user_id: UUID, logger: logging.Logger):
        super().__init__(
            message="Base currency is not set",
            log_message=f"User `{user_id}` has not chosen a base currency yet",
            error_code=ErrorCodeType.BASE_CURRENCY_NOT_SET,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class BaseCurrencyAlreadySet(ConflictException):
    def __init__(self, *, user_id: UUID, logger: logging.Logger):
        super().__init__(
            message="Base currency is already set",
            log_message=f"User `{user_id}` already has a base currency",
            error_code=ErrorCodeType.BASE_CURRENCY_ALREADY_SET,
            logger=logger,
            log_level=LogLevelType.ERROR,
        )


class BaseCurrencyMismatch(ConflictException):
    def __init__(self, *, user_id: UUID, merge_user_id: UUID, logger: logging.Logger):
        super().__init__(
            message="Base currencies differ",
            log_message=f"User `{user_id}` cannot merge user `{merge_user_id}` with another base currency",
            error_code=ErrorCodeType.BASE_CURRENCY_MISMATCH,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class UsernameAlreadyTaken(ConflictException):
    def __init__(self, *, user_id: UUID, logger: logging.Logger):
        super().__init__(
            message="Username is already taken",
            log_message=f"User `{user_id}` chose a username that another user has",
            error_code=ErrorCodeType.USERNAME_ALREADY_TAKEN,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class ProviderAlreadyLinked(ConflictException):
    def __init__(self, *, user_id: UUID, provider: ProviderType, logger: logging.Logger):
        super().__init__(
            message="Provider is already linked",
            log_message=f"User `{user_id}` already has a {provider.value} identity",
            error_code=ErrorCodeType.PROVIDER_ALREADY_LINKED,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class LastIdentityUnlinkForbidden(ConflictException):
    def __init__(self, *, user_id: UUID, provider: ProviderType, logger: logging.Logger):
        super().__init__(
            message="The last sign-in provider cannot be unlinked",
            log_message=f"User `{user_id}` tried to unlink {provider.value}, the last identity",
            error_code=ErrorCodeType.LAST_IDENTITY_UNLINK_FORBIDDEN,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class IdentityLinkedToAnotherUser(ConflictException):
    def __init__(self, *, user_id: UUID, provider: ProviderType, logger: logging.Logger):
        super().__init__(
            message="The identity is linked to another user",
            log_message=f"The {provider.value} identity linked for user `{user_id}` belongs to another user",
            error_code=ErrorCodeType.IDENTITY_LINKED_TO_ANOTHER_USER,
            logger=logger,
            log_level=LogLevelType.WARNING,
        )


class ClassificationReplacementRequired(ConflictException):
    def __init__(self, *, classification_id: UUID, logger: logging.Logger):
        super().__init__(
            message="A replacement type is required",
            log_message=f"Classification {classification_id} is in use or is the default",
            log_level=LogLevelType.INFO,
            error_code=ErrorCodeType.CLASSIFICATION_REPLACEMENT_REQUIRED,
            logger=logger,
        )


class ImportInProgress(ConflictException):
    def __init__(self, *, logger: logging.Logger):
        super().__init__(
            message="The transaction import cannot be changed in its current status",
            log_message="Transaction import is not in review",
            error_code=ErrorCodeType.IMPORT_IN_PROGRESS,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class ImportRunning(ConflictException):
    def __init__(self, *, logger: logging.Logger):
        super().__init__(
            message="A transaction import is running. Try again when it finishes.",
            log_message="Ledger write refused while a transaction import runs",
            error_code=ErrorCodeType.IMPORT_IN_PROGRESS,
            logger=logger,
            log_level=LogLevelType.INFO,
        )


class ImportNotReady(ConflictException):
    def __init__(self, *, import_id: UUID, logger: logging.Logger):
        super().__init__(
            message="The transaction import is not ready for this step",
            log_message=f"Transaction import `{import_id}` has errors, issues, undecided duplicates or no preview",
            error_code=ErrorCodeType.IMPORT_NOT_READY,
            logger=logger,
            log_level=LogLevelType.INFO,
        )
