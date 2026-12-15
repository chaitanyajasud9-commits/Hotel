import type { CSSProperties } from 'react';
import { useLocalization } from '../localization/LocalizationContext';

export type StoreThemeName = 'Thyme' | 'Aurora' | 'Glossy' | 'Ocean' | 'Sunset' | 'Midnight' | 'Sunrise' | 'Custom';

export interface StoreThemeSettings {
  themeName: StoreThemeName;
  themePrimary: string;
  themeAccent: string;
  themeBackground: string;
}

interface ThemeSwatchStyle extends CSSProperties {
  '--swatch-primary': string;
  '--swatch-accent': string;
  '--swatch-background': string;
}

export const defaultStoreThemeSettings: StoreThemeSettings = {
  themeName: 'Thyme',
  themePrimary: '#244B3A',
  themeAccent: '#C99A63',
  themeBackground: '#FAFBF8',
};

const presets: { name: StoreThemeName; description: string; colors: [string, string, string] }[] = [
  { name: 'Thyme', description: 'Warm and natural', colors: ['#244B3A', '#C99A63', '#FAFBF8'] },
  { name: 'Aurora', description: 'Cool and calm', colors: ['#4365A5', '#8168AA', '#F5F8FF'] },
  { name: 'Glossy', description: 'Bright and polished', colors: ['#A63E78', '#B05B89', '#FFF7FB'] },
  { name: 'Ocean', description: 'Fresh coastal blues', colors: ['#176C72', '#56A6A0', '#F1FAF9'] },
  { name: 'Sunset', description: 'Golden-hour warmth', colors: ['#A84F32', '#E3A04D', '#FFF7EF'] },
  { name: 'Midnight', description: 'A refined dark look', colors: ['#8AB7A1', '#D6B77A', '#17221F'] },
  { name: 'Sunrise', description: 'Orange, yellow, and pink gradient', colors: ['#D55C65', '#F2B84B', '#FFF5E9'] },
  { name: 'Custom', description: 'Choose your own colors', colors: ['#244B3A', '#C99A63', '#FAFBF8'] },
];

export function ThemePicker({
  value,
  onChange,
}: {
  value: StoreThemeSettings;
  onChange: (value: StoreThemeSettings) => void;
}) {
  const { translate } = useLocalization();
  const selectTheme = (themeName: StoreThemeName) => {
    const preset = presets.find((item) => item.name === themeName);
    onChange({
      ...value,
      themeName,
      ...(themeName !== 'Custom' && preset ? {
        themePrimary: preset.colors[0],
        themeAccent: preset.colors[1],
        themeBackground: preset.colors[2],
      } : {}),
    });
  };

  return <>
    <div className="theme-picker-grid" role="group" aria-label={translate('Storefront theme')}>
      {presets.map((preset) => {
        const colors = preset.name === 'Custom'
          ? [value.themePrimary, value.themeAccent, value.themeBackground]
          : preset.colors;
        return <button
          className={`theme-choice theme-choice-${preset.name.toLowerCase()} ${value.themeName === preset.name ? 'selected' : ''}`}
          type="button"
          key={preset.name}
          aria-pressed={value.themeName === preset.name}
          onClick={() => selectTheme(preset.name)}
        >
          <span className="theme-swatch" style={{ '--swatch-primary': colors[0], '--swatch-accent': colors[1], '--swatch-background': colors[2] } as ThemeSwatchStyle}>
            <span /><span /><span />
          </span>
          <strong>{translate(preset.name)}</strong>
          <small>{translate(preset.description)}</small>
        </button>;
      })}
    </div>
    {value.themeName === 'Custom' && <div className="theme-color-fields">
      <label className="form-label">{translate('Primary color')}<input className="form-control form-color" type="color" value={value.themePrimary} onChange={(event) => onChange({ ...value, themePrimary: event.target.value.toUpperCase() })} /></label>
      <label className="form-label">{translate('Accent color')}<input className="form-control form-color" type="color" value={value.themeAccent} onChange={(event) => onChange({ ...value, themeAccent: event.target.value.toUpperCase() })} /></label>
      <label className="form-label">{translate('Page background')}<input className="form-control form-color" type="color" value={value.themeBackground} onChange={(event) => onChange({ ...value, themeBackground: event.target.value.toUpperCase() })} /></label>
    </div>}
  </>;
}
