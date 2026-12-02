import { z } from 'zod';

import {
  createAmountPattern,
  formatAmountText,
  readPlainAmount,
  readSubmittedAmount,
} from '@/lib/amount-input';
import type { components } from '@/lib/api-schema';

type ImportBalanceChange = components['schemas']['ImportBalanceChange'];
type ImportBalanceDecision = components['schemas']['ImportBalanceDecision-Output'];

export type BalanceAccount = Readonly<{
  balance: ImportBalanceChange;
  minorUnits: number;
}>;

const balanceDecisionsShape = z.object({
  balances: z.record(
    z.string(),
    z.object({ real_balance: z.string(), base_currency_amount: z.string() }),
  ),
});

export type BalanceDecisionsInput = z.input<typeof balanceDecisionsShape>;

export function readAdjustment({
  realBalanceText,
  account,
}: Readonly<{ realBalanceText: string; account: BalanceAccount }>): number | undefined {
  const plainAmount = readPlainAmount(realBalanceText);
  const pattern = createAmountPattern({
    isSigned: true,
    isDraft: false,
    minorUnits: account.minorUnits,
  });
  if (!pattern.test(plainAmount)) {
    return undefined;
  }

  const scale = 10 ** account.minorUnits;
  const adjustment =
    (Math.round(Number(plainAmount) * scale) -
      Math.round(Number(account.balance.balance_after_import) * scale)) /
    scale;
  return adjustment;
}

export function isBaseAmountNeeded({
  realBalanceText,
  account,
}: Readonly<{ realBalanceText: string; account: BalanceAccount }>): boolean {
  const adjustment = readAdjustment({ realBalanceText, account });
  const isNeeded =
    account.balance.needs_base_currency_amount && adjustment !== undefined && adjustment !== 0;
  return isNeeded;
}

export function createBalanceDecisionsSchema({
  accounts,
  baseMinorUnits,
}: Readonly<{ accounts: readonly BalanceAccount[]; baseMinorUnits: number }>) {
  const basePattern = createAmountPattern({
    isSigned: false,
    isDraft: false,
    minorUnits: baseMinorUnits,
  });
  const schema = balanceDecisionsShape
    .superRefine(({ balances }, context) => {
      for (const account of accounts) {
        const key = account.balance.account_key;
        const fields = balances[key];
        if (fields === undefined || fields.real_balance.trim() === '') {
          continue;
        }

        if (readAdjustment({ realBalanceText: fields.real_balance, account }) === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['balances', key, 'real_balance'],
            message: `Enter an amount with up to ${String(account.minorUnits)} decimals.`,
          });
          continue;
        }

        const baseAmount = readPlainAmount(fields.base_currency_amount);
        const isBaseAmountValid = basePattern.test(baseAmount) && Number(baseAmount) > 0;
        const isNeeded = isBaseAmountNeeded({ realBalanceText: fields.real_balance, account });
        if (isNeeded && !isBaseAmountValid) {
          context.addIssue({
            code: 'custom',
            path: ['balances', key, 'base_currency_amount'],
            message: 'Enter the positive value of the adjustment.',
          });
        }
      }
    })
    .transform(({ balances }) =>
      accounts.flatMap((account) => {
        const key = account.balance.account_key;
        const fields = balances[key];
        if (fields === undefined || fields.real_balance.trim() === '') {
          return [];
        }

        const isNeeded = isBaseAmountNeeded({ realBalanceText: fields.real_balance, account });
        const decision = {
          account_key: key,
          real_balance: readSubmittedAmount({
            amountText: fields.real_balance,
            minorUnits: account.minorUnits,
          }),
          base_currency_amount: isNeeded
            ? readSubmittedAmount({
                amountText: fields.base_currency_amount,
                minorUnits: baseMinorUnits,
              })
            : null,
        };
        return [decision];
      }),
    );
  return schema;
}

export type BalanceDecisions = z.output<ReturnType<typeof createBalanceDecisionsSchema>>;

export function readBalanceDecisionValues({
  accounts,
  decisions,
  baseMinorUnits,
}: Readonly<{
  accounts: readonly BalanceAccount[];
  decisions: readonly ImportBalanceDecision[];
  baseMinorUnits: number;
}>): BalanceDecisionsInput {
  const decisionsByKey = new Map(decisions.map((decision) => [decision.account_key, decision]));
  const balances = Object.fromEntries(
    accounts.map(({ balance, minorUnits }) => {
      const decision = decisionsByKey.get(balance.account_key);
      const baseAmount = decision?.base_currency_amount ?? null;
      const fields = {
        real_balance:
          decision === undefined
            ? ''
            : formatAmountText({ plainAmount: decision.real_balance, minorUnits }),
        base_currency_amount:
          baseAmount === null
            ? ''
            : formatAmountText({ plainAmount: baseAmount, minorUnits: baseMinorUnits }),
      };
      return [balance.account_key, fields];
    }),
  );
  const values = { balances };
  return values;
}

function isSameAmount({
  amountText,
  savedAmount,
}: Readonly<{ amountText: string; savedAmount: string | null }>): boolean {
  const plainAmount = readPlainAmount(amountText);
  const isSame =
    plainAmount === ''
      ? savedAmount === null
      : savedAmount !== null && Number(plainAmount) === Number(savedAmount);
  return isSame;
}

export function hasBalanceChanges({
  accounts,
  values,
  decisions,
}: Readonly<{
  accounts: readonly BalanceAccount[];
  values: Readonly<BalanceDecisionsInput['balances']>;
  decisions: readonly ImportBalanceDecision[];
}>): boolean {
  const accountKeys = new Set(accounts.map(({ balance }) => balance.account_key));
  const hasStaleDecision = decisions.some(({ account_key }) => !accountKeys.has(account_key));
  const decisionsByKey = new Map(decisions.map((decision) => [decision.account_key, decision]));
  const hasChangedAccount = accounts.some((account) => {
    const fields = values[account.balance.account_key];
    const decision = decisionsByKey.get(account.balance.account_key);
    const realBalanceText = fields?.real_balance ?? '';
    const isRealBalanceSame = isSameAmount({
      amountText: realBalanceText,
      savedAmount: decision?.real_balance ?? null,
    });
    const isBaseAmountSame =
      !isBaseAmountNeeded({ realBalanceText, account }) ||
      isSameAmount({
        amountText: fields?.base_currency_amount ?? '',
        savedAmount: decision?.base_currency_amount ?? null,
      });
    return !isRealBalanceSame || !isBaseAmountSame;
  });
  const isChanged = hasStaleDecision || hasChangedAccount;
  return isChanged;
}
