import { redirect, type LoaderFunctionArgs } from 'react-router';

export function redirectToImport({
  request,
}: Readonly<Pick<LoaderFunctionArgs, 'request'>>): Response {
  const response = redirect(`/import${new URL(request.url).search}`);
  return response;
}
