import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { apiError } from '../../components/SocketBridge';
import { useLocalization, type Locale, type LocalePage } from '../../localization/LocalizationContext';
import { translateStatic } from '../../localization/translator';

const pages: { id: LocalePage; label: string }[] = [
  { id: 'common', label: 'Navigation and shared labels' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'orders', label: 'Orders' },
  { id: 'menu', label: 'Menu' },
  { id: 'tables', label: 'Tables' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'admin', label: 'Platform administration' },
  { id: 'settings', label: 'Settings' },
  { id: 'customer', label: 'Customer ordering' },
  { id: 'auth', label: 'Sign-in and registration' },
];

export function LocalizationEditor({ branchId }: { branchId: string }) {
  const { locale: activeLocale, translate } = useLocalization();
  const [locale, setLocale] = useState<Locale>(activeLocale);
  const [page, setPage] = useState<LocalePage>('dashboard');
  const [sourceLabels, setSourceLabels] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!branchId) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.get(`/restaurant/localization/${locale}/${page}`);
      setSourceLabels(data.sourceLabels);
      setLabels(data.labels);
    } catch (requestError) {
      setError(apiError(requestError));
      setSourceLabels({});
      setLabels({});
    } finally {
      setLoading(false);
    }
  }, [branchId, locale, page]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleLabels = useMemo(() => Object.entries(sourceLabels)
    .filter(([source]) => source.toLocaleLowerCase().includes(search.toLocaleLowerCase())), [search, sourceLabels]);

  const save = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(`/restaurant/localization/${locale}/${page}`, { labels });
      setLabels(data.labels);
      setNotice('Translations saved for this branch.');
    } catch (requestError) {
      setError(apiError(requestError));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const resets = Object.fromEntries(Object.keys(sourceLabels).map((key) => [key, null]));
      const { data } = await api.put(`/restaurant/localization/${locale}/${page}`, { labels: resets });
      setLabels(data.labels);
      setNotice('Branch translations reset to the default bundle.');
    } catch (requestError) {
      setError(apiError(requestError));
    } finally {
      setSaving(false);
    }
  };

  return <article className="surface-card localization-editor">
    <div className="localization-editor-heading">
      <div><span className="eyebrow">{translate('YOUR BRANCH, YOUR WORDS')}</span><h2>{translate('Page labels & languages')}</h2>
        <p className="settings-note">{translate('Edit English or Marathi labels. Changes apply only to the selected branch.')}</p>
      </div>
      <div className="localization-editor-actions">
        <label className="form-label">{translate('Language')}<select className="form-select" value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
          <option value="en">{translate('English')}</option><option value="mr">{translateStatic("मराठी")}</option>
        </select></label>
        <label className="form-label">{translate('Page')}<select className="form-select" value={page} onChange={(event) => setPage(event.target.value as LocalePage)}>
          {pages.map((item) => <option value={item.id} key={item.id}>{translate(item.label)}</option>)}
        </select></label>
      </div>
    </div>
    <div className="localization-list-toolbar">
      <input className="form-control" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={translate('Filter labels')} aria-label={translate('Filter labels')} />
      <span>{visibleLabels.length} {translate('labels')}</span>
      <button className="btn btn-soft" type="button" disabled={saving || loading || Object.keys(sourceLabels).length === 0} onClick={() => void reset()}>{translate('Reset page')}</button>
      <button className="btn btn-forest" type="button" disabled={saving || loading || !visibleLabels.length} onClick={() => void save()}>{saving ? translate('Saving…') : translate('Save labels')}</button>
    </div>
    {error && <div className="alert alert-danger py-2">{error}</div>}
    {notice && <div className="success-text" role="status">{translate(notice)}</div>}
    {loading ? <div className="inventory-empty">{translate('Loading page labels…')}</div> : !visibleLabels.length ? <div className="inventory-empty">{translate('No labels match this filter.')}</div> :
      <div className="localization-label-list">{visibleLabels.map(([source]) => <label className="localization-label-row" key={source}>
        <span title={source}>{source}</span>
        <textarea className="form-control" rows={1} maxLength={500} value={labels[source] ?? source}
          aria-label={`${translate('Translation for')} ${source}`}
          onChange={(event) => setLabels((current) => ({ ...current, [source]: event.target.value }))} />
      </label>)}</div>}
  </article>;
}
