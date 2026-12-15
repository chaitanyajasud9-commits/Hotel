let activeLabels: Record<string, string> = {};

export function setActiveLabels(labels: Record<string, string>): void {
  activeLabels = labels;
}

export function translateStatic(source: string): string {
  const normalized = source.trim().replace(/\s+/g, ' ');
  const translated = activeLabels[normalized];
  if (!normalized || !translated || translated === normalized) return source;
  const leading = source.match(/^\s*/)?.[0] ?? '';
  const trailing = source.match(/\s*$/)?.[0] ?? '';
  return `${leading}${translated}${trailing}`;
}
