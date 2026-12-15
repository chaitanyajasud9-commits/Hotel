import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const supportedLocales = ['en', 'mr'] as const;
export const localizationPages = ['common', 'dashboard', 'orders', 'menu', 'tables', 'inventory', 'admin', 'settings', 'customer', 'auth'] as const;
export type SupportedLocale = typeof supportedLocales[number];
export type LocalizationPage = typeof localizationPages[number];
export type PageLabels = Record<string, string>;

const localeRoot = path.resolve(__dirname, '../../../locales');
const labelObjectSchema = z.record(z.string().min(1).max(200), z.string().max(500)).refine((value) => Object.keys(value).length <= 500);
const writes = new Map<string, Promise<{ locale: SupportedLocale; page: LocalizationPage; labels: PageLabels; sourceLabels: PageLabels }>>();

export function parseLocalePage(localeValue: string, pageValue: string): { locale: SupportedLocale; page: LocalizationPage } | undefined {
  const locale = localeValue.toLowerCase() === 'marathi' ? 'mr' : localeValue.toLowerCase();
  if (!supportedLocales.includes(locale as SupportedLocale) || !localizationPages.includes(pageValue as LocalizationPage)) return undefined;
  return { locale: locale as SupportedLocale, page: pageValue as LocalizationPage };
}

function branchDirectory(tenantId: string, dataSpace: string): string {
  const uuid = z.string().guid();
  if (!uuid.safeParse(tenantId).success || !uuid.safeParse(dataSpace).success) {
    throw Object.assign(new Error('Invalid branch localization scope'), { status: 400 });
  }
  return path.join(localeRoot, 'branches', tenantId.toLowerCase(), dataSpace.toLowerCase());
}

async function readLabels(filePath: string, allowMissing: boolean): Promise<PageLabels> {
  let contents: string;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(contents);
  } catch {
    throw Object.assign(new Error('Localization JSON is invalid'), { status: 500 });
  }
  const parsed = labelObjectSchema.safeParse(parsedJson);
  if (!parsed.success) throw Object.assign(new Error('Localization JSON has an invalid shape'), { status: 500 });
  return parsed.data;
}

async function readDefaults(locale: SupportedLocale, page: LocalizationPage): Promise<PageLabels> {
  const filePath = path.join(localeRoot, 'default', locale, `${page}.json`);
  const labels = await readLabels(filePath, false);
  if (!Object.keys(labels).length) throw Object.assign(new Error('Localization defaults are empty'), { status: 500 });
  return labels;
}

async function readOverrides(tenantId: string, dataSpace: string, locale: SupportedLocale, page: LocalizationPage): Promise<PageLabels> {
  const filePath = path.join(branchDirectory(tenantId, dataSpace), locale, `${page}.json`);
  return readLabels(filePath, true);
}

export async function getPageLabels(tenantId: string, dataSpace: string, locale: SupportedLocale, page: LocalizationPage) {
  const [sourceLabels, overrides] = await Promise.all([
    readDefaults(locale, page),
    readOverrides(tenantId, dataSpace, locale, page),
  ]);
  for (const key of Object.keys(overrides)) {
    if (!Object.prototype.hasOwnProperty.call(sourceLabels, key)) {
      throw Object.assign(new Error('Localization override contains an unknown label'), { status: 500 });
    }
  }
  return { locale, page, sourceLabels, labels: { ...sourceLabels, ...overrides } };
}

export async function updatePageLabels(
  tenantId: string,
  dataSpace: string,
  locale: SupportedLocale,
  page: LocalizationPage,
  updates: unknown,
) {
  const parsedUpdates = z.record(z.string().min(1).max(200), z.string().max(500).nullable())
    .refine((value) => Object.keys(value).length <= 500)
    .safeParse(updates);
  if (!parsedUpdates.success) throw Object.assign(new Error('Labels must be a JSON object with up to 500 string values'), { status: 400 });

  const directory = branchDirectory(tenantId, dataSpace);
  const filePath = path.join(directory, locale, `${page}.json`);
  const previous = writes.get(filePath) ?? Promise.resolve({ locale, page, labels: {}, sourceLabels: {} });
  const operation = previous.catch(() => ({ locale, page, labels: {}, sourceLabels: {} })).then(async () => {
    const sourceLabels = await readDefaults(locale, page);
    const currentOverrides = await readLabels(filePath, true);
    for (const key of Object.keys(currentOverrides)) {
      if (!Object.prototype.hasOwnProperty.call(sourceLabels, key)) {
        throw Object.assign(new Error('Localization override contains an unknown label'), { status: 500 });
      }
    }
    for (const [key, value] of Object.entries(parsedUpdates.data)) {
      if (!Object.prototype.hasOwnProperty.call(sourceLabels, key)) {
        throw Object.assign(new Error(`Unknown localization label: ${key}`), { status: 400 });
      }
      if (value === null || value === sourceLabels[key]) delete currentOverrides[key];
      else currentOverrides[key] = value;
    }

    if (Object.keys(currentOverrides).length === 0) {
      try {
        await unlink(filePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    } else {
      await mkdir(path.dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
      await writeFile(temporaryPath, `${JSON.stringify(currentOverrides, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      try {
        await rename(temporaryPath, filePath);
      } catch (error) {
        try {
          await unlink(temporaryPath);
        } catch (cleanupError) {
          if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') throw cleanupError;
        }
        throw error;
      }
    }
    return { locale, page, sourceLabels, labels: { ...sourceLabels, ...currentOverrides } };
  });
  writes.set(filePath, operation);
  try {
    return await operation;
  } finally {
    if (writes.get(filePath) === operation) writes.delete(filePath);
  }
}
