const REVOKE_DELAY_MS = 10_000;

export function saveFile({
  blob,
  disposition,
}: Readonly<{ blob: Blob; disposition: string | null }>): void {
  const fileName = disposition?.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  const name = (fileName?.[1] ?? fileName?.[2]?.trim())?.split(/[/\\]/).at(-1);
  if (name === undefined || name === '') {
    throw new Error('The download did not include a file name.');
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_DELAY_MS);
}
