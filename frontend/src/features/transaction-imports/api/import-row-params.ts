import { z } from 'zod';

const IMPORT_PARAM = 'import';
const STEP_PARAM = 'step';
const PAGE_PARAM = 'page';
const ERRORS_PARAM = 'errors';

const importIdSchema = z.uuid();
const stepSchema = z.enum(['match', 'preview']);
const pageSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
const errorsSchema = z.enum(['true', 'false']).transform((value) => value === 'true');

export type ImportStep = 'file' | z.infer<typeof stepSchema>;

function readImportOwner(searchParams: URLSearchParams): string | undefined {
  const owner = importIdSchema.safeParse(searchParams.get(IMPORT_PARAM));
  return owner.data;
}

function writeImportOwner({
  searchParams,
  importId,
}: Readonly<{ searchParams: URLSearchParams; importId: string }>): URLSearchParams {
  const next = new URLSearchParams(searchParams);
  if (readImportOwner(searchParams) !== importId) {
    next.delete(STEP_PARAM);
    next.delete(PAGE_PARAM);
    next.delete(ERRORS_PARAM);
  }
  next.set(IMPORT_PARAM, importId);
  return next;
}

export function readImportStep({
  searchParams,
  importId,
}: Readonly<{ searchParams: URLSearchParams; importId: string }>): ImportStep {
  const step = stepSchema.safeParse(searchParams.get(STEP_PARAM));
  const currentStep =
    readImportOwner(searchParams) === importId && step.success ? step.data : 'file';
  return currentStep;
}

export function writeImportStep({
  searchParams,
  importId,
  step,
}: Readonly<{
  searchParams: URLSearchParams;
  importId: string;
  step: ImportStep;
}>): URLSearchParams {
  const next = writeImportOwner({ searchParams, importId });
  if (step === 'file') {
    next.delete(STEP_PARAM);
  } else {
    next.set(STEP_PARAM, step);
  }
  return next;
}

type ImportRowParams = Readonly<{ page: number; hasErrors: boolean | undefined }>;

export function readImportRowParams({
  searchParams,
  importId,
}: Readonly<{ searchParams: URLSearchParams; importId: string }>): ImportRowParams {
  if (readImportOwner(searchParams) !== importId) {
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
  const next = writeImportOwner({ searchParams, importId });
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
