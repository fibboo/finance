import { z } from 'zod';

import type { Classification } from './classification-queries';

type ClassificationFilterParam = 'account_type' | 'category_type';

export function readClassificationFilter({
  searchParams,
  param,
  classifications,
}: Readonly<{
  searchParams: URLSearchParams;
  param: ClassificationFilterParam;
  classifications: readonly Classification[] | undefined;
}>): readonly string[] {
  if (classifications === undefined || classifications.length < 2) {
    return [];
  }

  const paramIds = searchParams
    .getAll(param)
    .map((paramValue) => z.uuid().safeParse(paramValue))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data);
  const classificationIds = classifications
    .filter((classification) => paramIds.includes(classification.id))
    .map((classification) => classification.id);
  return classificationIds;
}

export function writeClassificationFilter({
  searchParams,
  param,
  classificationIds,
}: Readonly<{
  searchParams: URLSearchParams;
  param: ClassificationFilterParam;
  classificationIds: readonly string[];
}>): URLSearchParams {
  const nextSearchParams = new URLSearchParams(searchParams);
  nextSearchParams.delete(param);
  classificationIds.forEach((classificationId) => {
    nextSearchParams.append(param, classificationId);
  });

  return nextSearchParams;
}
