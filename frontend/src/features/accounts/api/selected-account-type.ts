import { z } from 'zod';

export const SELECTED_ACCOUNT_TYPE_PARAM = 'account_type';
export const TYPE_ACCOUNT_PARAM = 'type_account';
const ACCOUNT_TYPE_LINK_ID_PREFIX = 'account-type-link-';
const TYPE_ACCOUNT_LINK_ID_PREFIX = 'type-account-link-';

function readIdParam({
  searchParams,
  param,
}: Readonly<{ searchParams: URLSearchParams; param: string }>): string | undefined {
  const parsedId = z.uuid().safeParse(searchParams.get(param));
  const id = parsedId.success ? parsedId.data : undefined;
  return id;
}

export function readSelectedAccountTypeId(searchParams: URLSearchParams): string | undefined {
  const accountTypeId = readIdParam({ searchParams, param: SELECTED_ACCOUNT_TYPE_PARAM });
  return accountTypeId;
}

export function readTypeAccountId(searchParams: URLSearchParams): string | undefined {
  const typeAccountId = readIdParam({ searchParams, param: TYPE_ACCOUNT_PARAM });
  return typeAccountId;
}

export function writeSelectedAccountType({
  searchParams,
  accountTypeId,
}: Readonly<{
  searchParams: URLSearchParams;
  accountTypeId: string | undefined;
}>): URLSearchParams {
  const nextSearchParams = new URLSearchParams(searchParams);
  nextSearchParams.delete(SELECTED_ACCOUNT_TYPE_PARAM);
  nextSearchParams.delete(TYPE_ACCOUNT_PARAM);
  if (accountTypeId !== undefined) {
    nextSearchParams.set(SELECTED_ACCOUNT_TYPE_PARAM, accountTypeId);
  }

  return nextSearchParams;
}

export function writeTypeAccount({
  searchParams,
  accountTypeId,
  accountId,
}: Readonly<{
  searchParams: URLSearchParams;
  accountTypeId: string;
  accountId: string | undefined;
}>): URLSearchParams {
  const nextSearchParams = writeSelectedAccountType({ searchParams, accountTypeId });
  if (accountId !== undefined) {
    nextSearchParams.set(TYPE_ACCOUNT_PARAM, accountId);
  }

  return nextSearchParams;
}

export function readAccountTypeLinkId(accountTypeId: string): string {
  const linkId = `${ACCOUNT_TYPE_LINK_ID_PREFIX}${accountTypeId}`;
  return linkId;
}

export function readTypeAccountLinkId(accountId: string): string {
  const linkId = `${TYPE_ACCOUNT_LINK_ID_PREFIX}${accountId}`;
  return linkId;
}
