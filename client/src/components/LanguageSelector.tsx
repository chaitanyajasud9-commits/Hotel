import { useLocalization } from '../localization/LocalizationContext';
import { translateStatic } from '../localization/translator';

export function LanguageSelector({ className }: { className?: string }) {
  const { locale, setLocale, translate, loadError } = useLocalization();
  return <div className="language-control">
    <label className={className ?? 'language-selector'}>
    <span className="visually-hidden">{translate('Select language')}</span>
    <select value={locale} aria-label={translate('Select language')} onChange={(event) => setLocale(event.target.value as 'en' | 'mr')}>
      <option value="en">{translateStatic("English")}</option>
      <option value="mr">{translateStatic("मराठी")}</option>
    </select>
    </label>
    {loadError && <span className="language-error" role="status">{loadError}</span>}
  </div>;
}
