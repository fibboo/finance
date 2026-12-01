type ListPage<Entry> = Readonly<{ items: readonly Entry[]; pages: number }>;

export async function readAllPages<Entry>(
  fetchPage: (page: number) => Promise<ListPage<Entry>>,
): Promise<Entry[]> {
  const entries: Entry[] = [];
  let page = 1;
  let total = 1;
  while (page <= total) {
    const next = await fetchPage(page);
    entries.push(...next.items);
    total = next.pages;
    page += 1;
  }
  return entries;
}
