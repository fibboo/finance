import styles from './import-controls.module.css';

export const IMPORT_ICON_PATH =
  'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 18v-7M9 14l3-3 3 3';

const paths = {
  import: IMPORT_ICON_PATH,
  check: 'M5 12l4 4L19 6',
  back: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  warning: 'M12 4 3 20h18zM12 10v4M12 17v.5',
  restore: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4',
} as const;

export function ImportIcon({ icon }: Readonly<{ icon: keyof typeof paths }>) {
  return (
    <svg className={styles['icon']} viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[icon]} />
    </svg>
  );
}
