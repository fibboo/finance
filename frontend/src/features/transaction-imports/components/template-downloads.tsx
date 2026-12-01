import { useMutation } from '@tanstack/react-query';

import { importFileFormatValues } from '@/lib/api-schema';

import { transactionImportMutations } from '../api/transaction-import-mutations';
import styles from './import-controls.module.css';
import disclosure from './template-downloads.module.css';
import { ImportIcon } from './import-icon';

export function TemplateDownloads() {
  const download = useMutation(transactionImportMutations.template());

  return (
    <section className={styles['card']} aria-labelledby="import-templates-title">
      <h2 id="import-templates-title" className={styles['cardTitle']}>
        Get the template
      </h2>
      <p className={styles['text']}>
        Fill in one row per transaction. The XLSX template explains every column on its Instructions
        sheet.
      </p>
      <div className={styles['buttons']}>
        {importFileFormatValues.map((format) => (
          <button
            key={format}
            type="button"
            className={styles['secondaryButton']}
            disabled={download.isPending}
            onClick={() => {
              download.mutate(format);
            }}
          >
            <ImportIcon icon="download" />
            {format} template
          </button>
        ))}
      </div>
      <details className={disclosure['disclosure']}>
        <summary className={disclosure['disclosureSummary']}>
          <span>
            <span className={disclosure['disclosureTitle']}>CSV rules</span>
            <span className={disclosure['disclosureHint']}>How to fill a CSV file</span>
          </span>
          <span className={disclosure['disclosureChevron']}>
            <ImportIcon icon="next" />
          </span>
        </summary>
        <ul className={disclosure['rulesList']}>
          <li>
            Save as comma-separated UTF-8 and keep the template header. Enter one transaction per
            row.
          </li>
          <li>Use names for accounts, categories, income sources and locations.</li>
          <li>
            Use YYYY-MM-DD for Date, YYYY-MM for Income month and codes such as USD for currencies.
          </li>
          <li>
            Use a decimal point and no more decimal places than the amount's currency has: two for
            USD, none for JPY. Enter positive amounts except for adjustments, which take a signed
            amount.
          </li>
          <li>
            <strong>Expense.</strong> Enter the money account in From, the category in To and the
            debited Amount and Currency. For a purchase in another currency, also fill To amount and
            To currency. Leave Location blank to use “No location”.
          </li>
          <li>
            <strong>Income.</strong> Enter the income source in From, the money account in To, the
            amount and currency paid, and the receiving currency in To currency. If converted, enter
            the credited amount in To amount. Enter Base amount when neither currency is the base
            currency. Fill Income month.
          </li>
          <li>
            <strong>Transfer.</strong> Enter the sending account in From, the receiving account in
            To, the withdrawn amount and currency, and the receiving currency in To currency. Fill
            To amount only for a cross-currency transfer into a currency other than the base
            currency. Record fees as separate expenses.
          </li>
          <li>
            <strong>Adjustment.</strong> Enter the money account in From and leave To blank. Enter
            the account currency and the signed change in Amount. Enter Base amount for a
            foreign-currency account without a rate on that date.
          </li>
        </ul>
      </details>
    </section>
  );
}
