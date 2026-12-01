from pydantic import BaseModel

from app.schemas.accounting.currency import CurrencyItem
from app.schemas.dictionary import DictionaryItem


class AccountingDictionaries(BaseModel):
    currencies: list[CurrencyItem]
    category_purposes: list[DictionaryItem] | None = None
    transaction_types: list[DictionaryItem]
    transaction_orders: list[DictionaryItem]
    import_columns: list[DictionaryItem] | None = None
    import_entity_kinds: list[DictionaryItem] | None = None
    import_match_issues: list[DictionaryItem] | None = None
    import_statuses: list[DictionaryItem] | None = None
