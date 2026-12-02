export function readAccountCountText(accountCount: number): string {
  const accountCountText = accountCount === 1 ? '1 account' : `${String(accountCount)} accounts`;
  return accountCountText;
}
