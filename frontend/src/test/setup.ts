import '@testing-library/jest-dom/vitest';

import { cleanup, configure } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { dismissErrorNotification } from '@/components/error-notification/error-notification-store';
import { signOut } from '@/features/auth/api/session';

configure({ asyncUtilTimeout: 5000 });

export const defaultMoneyTypeId = '10000000-0000-4000-8000-000000000001';
export const defaultCategoryTypeId = '10000000-0000-4000-8000-000000000002';

export const server = setupServer(
  http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
    HttpResponse.json([
      { id: defaultMoneyTypeId, name: 'Standard', kind: 'MONEY_ACCOUNT', is_default: true },
    ]),
  ),
  http.get('http://localhost/api/accounting/classifications/EXPENSE_CATEGORY', () =>
    HttpResponse.json([
      { id: defaultCategoryTypeId, name: 'Standard', kind: 'EXPENSE_CATEGORY', is_default: true },
    ]),
  ),
);

let lockQueue: Promise<unknown> = Promise.resolve();

class IntersectionObserverStub implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = '0px';
  readonly scrollMargin = '0px';
  readonly thresholds = [0];
  readonly #callback: IntersectionObserverCallback;
  #isConnected = true;

  constructor(callback: IntersectionObserverCallback) {
    this.#callback = callback;
  }

  observe(target: Element): void {
    queueMicrotask(() => {
      if (this.#isConnected) {
        const bounds = target.getBoundingClientRect();
        this.#callback(
          [
            {
              target,
              isIntersecting: true,
              intersectionRatio: 1,
              boundingClientRect: bounds,
              intersectionRect: bounds,
              rootBounds: null,
              time: performance.now(),
            },
          ],
          this,
        );
      }
    });
  }

  unobserve(): void {
    this.#isConnected = false;
  }

  disconnect(): void {
    this.#isConnected = false;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (_name: string, callback: () => Promise<unknown>) => {
        const granted = lockQueue.then(callback);
        lockQueue = granted.then(
          () => undefined,
          () => undefined,
        );

        return granted;
      },
    },
  });
});

const ROOT_FONT_SIZE = 16;

function readIsWidthMatched(query: string): boolean {
  const conditions = [
    ...query.matchAll(
      /\((min|max)-width: (?:calc\()?(\d+(?:\.\d+)?)rem(?: - (\d+(?:\.\d+)?)rem\))?\)/g,
    ),
  ];
  const isWidthMatched =
    conditions.length > 0 &&
    conditions.every(([, bound, widthRem, subtractedRem = '0']) => {
      const width = (Number(widthRem) - Number(subtractedRem)) * ROOT_FONT_SIZE;
      return bound === 'min' ? window.innerWidth >= width : window.innerWidth <= width;
    });
  return isWidthMatched;
}

function matchMinWidth(query: string): MediaQueryList {
  const mediaQueryList = {
    matches: query.split(',').some(readIsWidthMatched),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  };
  return mediaQueryList;
}

const previouslyFocusedElements = new WeakMap<HTMLDialogElement, Element | null>();

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.style.display = 'block';
    },
  });
});

function cancelOpenDialog(event: KeyboardEvent) {
  const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1) ?? null;
  if (event.key === 'Escape' && !event.defaultPrevented && dialog !== null) {
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  }
}

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        previouslyFocusedElements.set(this, document.activeElement);
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        if (this.hasAttribute('open')) {
          this.removeAttribute('open');
          const previouslyFocusedElement = previouslyFocusedElements.get(this);
          if (previouslyFocusedElement instanceof HTMLElement) {
            previouslyFocusedElement.focus();
          }
          this.dispatchEvent(new Event('close'));
        }
      },
    },
  });
  document.addEventListener('keydown', cancelOpenDialog);
});

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  vi.stubGlobal('matchMedia', matchMinWidth);
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });
  Object.defineProperty(Element.prototype, 'scrollBy', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });
  Object.defineProperty(Element.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });
});

afterEach(async () => {
  cleanup();
  server.use(http.post('http://localhost/api/user/auth/revoke', () => HttpResponse.json(null)));
  await signOut();
  server.resetHandlers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  dismissErrorNotification();
});

afterAll(() => {
  server.close();
});
