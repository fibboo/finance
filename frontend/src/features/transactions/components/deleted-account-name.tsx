import styles from './deleted-account-name.module.css';

type DeletedAccountNameProps = Readonly<{ name: string }>;

export function DeletedAccountName({ name }: DeletedAccountNameProps) {
  return (
    <>
      <span className={styles['deletedAccountName']} aria-hidden="true">
        {name}
      </span>
      <span className="visually-hidden">{`${name}, deleted`}</span>
    </>
  );
}
