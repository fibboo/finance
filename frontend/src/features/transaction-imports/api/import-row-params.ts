import { z } from 'zod';

const IMPORT_PARAM = 'import';
const PAGE_PARAM = 'page';
const ERRORS_PARAM = 'errors';

const importIdSchema = z.uuid();
const pageSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
const errorsSchema = z.enum(['true', 'false']).transform((value) => value === 'true');

type ImportRowParams = Readonly<{ page: number; hasErrors: boolean | undefined }>;

export function readImportRowParams({
  searchParams,
  importId,
}: Readonly<{ searchParams: URLSearchParams; importId: string }>): ImportRowParams {
  const owner = importIdSchema.safeParse(searchParams.get(IMPORT_PARAM));
  if (!owner.success || owner.data !== importId) {
    const defaultParams = { page: 1, hasErrors: undefined };
    return defaultParams;
  }

  const page = pageSchema.safeParse(searchParams.get(PAGE_PARAM));
  const errors = errorsSchema.safeParse(searchParams.get(ERRORS_PARAM));
  const rowParams = {
    page: page.success ? page.data : 1,
    hasErrors: errors.success ? errors.data : undefined,
  };
  return rowParams;
}

export function writeImportRowParams({
  searchParams,
  importId,
  page,
  hasErrors,
}: Readonly<{ searchParams: URLSearchParams; importId: string }> &
  ImportRowParams): URLSearchParams {
  const next = new URLSearchParams(searchParams);
  next.set(IMPORT_PARAM, importId);
  next.delete(PAGE_PARAM);
  next.delete(ERRORS_PARAM);
  if (page > 1) {
    next.set(PAGE_PARAM, String(page));
  }
  if (hasErrors !== undefined) {
    next.set(ERRORS_PARAM, String(hasErrors));
  }
  return next;
}
