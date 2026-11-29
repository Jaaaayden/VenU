import { describe, expect, it } from '@jest/globals';

import { DEFAULT_READ_ALOUD_SETTINGS, parseReadAloudSettings, speechLocale } from '../read-aloud';

describe('read aloud settings', () => {
  it('defaults to off at a comfortable speed', () => {
    expect(parseReadAloudSettings(null)).toEqual(DEFAULT_READ_ALOUD_SETTINGS);
    expect(DEFAULT_READ_ALOUD_SETTINGS).toMatchObject({ enabled: false, hoverEnabled: false, rate: 0.9 });
  });

  it('restores valid saved values and ignores malformed values', () => {
    expect(parseReadAloudSettings('{"enabled":true,"hoverEnabled":true,"rate":1.1}')).toEqual({ enabled: true, hoverEnabled: true, rate: 1.1 });
    expect(parseReadAloudSettings({ enabled: true, hoverEnabled: 'yes', rate: 4 })).toEqual({ enabled: true, hoverEnabled: false, rate: 0.9 });
    expect(parseReadAloudSettings('{broken')).toEqual(DEFAULT_READ_ALOUD_SETTINGS);
    expect(parseReadAloudSettings([])).toEqual(DEFAULT_READ_ALOUD_SETTINGS);
  });

  it('maps VenU UI languages to browser speech locales', () => {
    expect(speechLocale('en')).toBe('en-US');
    expect(speechLocale('es-MX')).toBe('es-ES');
    expect(speechLocale('zh')).toBe('zh-CN');
    expect(speechLocale('tl')).toBe('tl-PH');
    expect(speechLocale('pt_BR')).toBe('pt-BR');
    expect(speechLocale('unknown')).toBe('en-US');
  });
});