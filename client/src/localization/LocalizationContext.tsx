import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../state/AuthContext';
import { setActiveLabels } from './translator';

export type Locale = 'en' | 'mr';
export type LocalePage = 'common' | 'dashboard' | 'orders' | 'menu' | 'tables' | 'inventory' | 'admin' | 'settings' | 'customer' | 'auth';
type Labels = Record<string, string>;

const pageFiles = import.meta.glob<Labels>('../../../locales/default/*/*.json', { eager: true, import: 'default' });
const emptyLabels: Labels = {};

function getDefaultLabels(locale: Locale, page: LocalePage): Labels {
  return pageFiles[`../../../locales/default/${locale}/${page}.json`] ?? emptyLabels;
}

function getPage(pathname: string): LocalePage {
  if (pathname === '/order') return 'customer';
  if (pathname === '/app/orders') return 'orders';
  if (pathname === '/app/menu') return 'menu';
  if (pathname === '/app/tables') return 'tables';
  if (pathname === '/app/inventory') return 'inventory';
  if (pathname === '/app/platform') return 'admin';
  if (pathname === '/app/settings') return 'settings';
  if (pathname.startsWith('/app')) return 'dashboard';
  return 'auth';
}

function readLocale(): Locale {
  const saved = localStorage.getItem('restaurant_locale')?.toLowerCase();
  return saved === 'mr' || saved === 'marathi' ? 'mr' : 'en';
}

function mergeDefaults(locale: Locale, page: LocalePage): Labels {
  return { ...getDefaultLabels(locale, 'common'), ...getDefaultLabels(locale, page) };
}

interface LocalizationState {
  locale: Locale;
  page: LocalePage;
  branchId: string;
  labels: Labels;
  loadError: string;
  setLocale: (locale: Locale) => void;
  setBranchId: (branchId: string) => void;
  translate: (source: string) => string;
}

const LocalizationContext = createContext<LocalizationState | null>(null);

export function LocalizationProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const { user, loading } = useAuth();
  const page = getPage(pathname);
  const [locale, setLocaleState] = useState<Locale>(readLocale);
  const [branchId, setBranchState] = useState(() => localStorage.getItem('restaurant_branch') ?? '');
  const [labels, setLabels] = useState<Labels>(() => mergeDefaults(readLocale(), getPage(window.location.pathname)));
  const [loadError, setLoadError] = useState('');
  const queryBranch = new URLSearchParams(search).get('branch');

  const setLocale = useCallback((nextLocale: Locale) => {
    localStorage.setItem('restaurant_locale', nextLocale);
    setLocaleState(nextLocale);
  }, []);

  const setBranchId = useCallback((nextBranchId: string) => {
    setBranchState(nextBranchId);
    if (nextBranchId) localStorage.setItem('restaurant_branch', nextBranchId);
    else localStorage.removeItem('restaurant_branch');
  }, []);

  useEffect(() => {
    if (queryBranch && queryBranch !== branchId) setBranchId(queryBranch);
  }, [branchId, queryBranch, setBranchId]);

  useEffect(() => {
    let active = true;
    const defaults = mergeDefaults(locale, page);
    setLabels(defaults);
    setLoadError('');

    const isCustomerPage = pathname === '/order';
    const currentBranch = queryBranch || branchId;
    if (page === 'auth' || !currentBranch || (!isCustomerPage && (loading || !user))) return () => { active = false; };

    const pages: LocalePage[] = page === 'common' ? ['common'] : ['common', page];
    const requests = pages.map((labelPage) => isCustomerPage
      ? api.get(`/customer/public/${encodeURIComponent(currentBranch)}/localization/${locale}/${labelPage}`)
      : api.get(`/restaurant/localization/${locale}/${labelPage}`));

    Promise.all(requests).then((responses) => {
      if (!active) return;
      setLabels(Object.assign({}, ...responses.map((response) => response.data.labels)));
    }).catch((error: unknown) => {
      if (active) {
        setLabels(defaults);
        setLoadError(error instanceof Error ? error.message : 'Unable to load branch translations');
      }
    });
    return () => { active = false; };
  }, [branchId, loading, locale, page, pathname, queryBranch, user]);

  useEffect(() => { setActiveLabels(labels); }, [labels]);

  const translate = useCallback((source: string) => {
    const key = source.trim().replace(/\s+/g, ' ');
    const value = labels[key];
    if (!key || !value || value === key) return source;
    const leading = source.match(/^\s*/)?.[0] ?? '';
    const trailing = source.match(/\s*$/)?.[0] ?? '';
    return `${leading}${value}${trailing}`;
  }, [labels]);

  const value = useMemo(() => ({ locale, page, branchId, labels, loadError, setLocale, setBranchId, translate }),
    [branchId, labels, loadError, locale, page, setBranchId, setLocale, translate]);
  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>;
}

export function useLocalization(): LocalizationState {
  const value = useContext(LocalizationContext);
  if (!value) throw new Error('useLocalization must be used inside LocalizationProvider');
  return value;
}
