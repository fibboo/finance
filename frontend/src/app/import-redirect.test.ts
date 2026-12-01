import { expect, test } from 'vitest';

import { redirectToImport } from '@/app/import-redirect';

test('sends an old import link to the import section with its search', () => {
  // arrange
  const request = new Request(
    'http://localhost/transactions/import?import=3245dc7e-cacd-4b04-9fb0-e51668e4644b&step=match',
  );

  // act
  const response = redirectToImport({ request });

  // assert
  expect(response.status).toBe(302);
  expect(response.headers.get('Location')).toBe(
    '/import?import=3245dc7e-cacd-4b04-9fb0-e51668e4644b&step=match',
  );
});
