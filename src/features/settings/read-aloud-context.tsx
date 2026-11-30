import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { useUiLanguage } from '@/i18n';

import { DEFAULT_READ_ALOUD_SETTINGS, parseReadAloudSettings, READ_ALOUD_STORAGE_KEY, speechLocale, type ReadAloudSettings } from './read-aloud';

interface ReadAloudContextValue {
  settings: ReadAloudSettings;
  /** True when this browser exposes the Web Speech API. */
  available: boolean;
  updateSettings(settings: Partial<ReadAloudSettings>): void;
  speak(text: string): void;
  stop(): void;
}

const ReadAloudContext = createContext<ReadAloudContextValue | null>(null);

function hasSpeechApi(): boolean {
  return (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function ReadAloudProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ReadAloudSettings>(DEFAULT_READ_ALOUD_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const { language } = useUiLanguage();
  const settingsRef = useRef(settings);
  const languageRef = useRef(language);
  const wasEnabled = useRef(false);
  const changedBeforeLoad = useRef(false);
  // Kept current for speak() and the page listeners, which run after effects.
  useEffect(() => {
    settingsRef.current = settings;
    languageRef.current = language;
  }, [settings, language]);
  const available = hasSpeechApi();

  const stop = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);

  const speak = useCallback((text: string) => {
    const cleanText = text.trim();
    if (!cleanText || !hasSpeechApi() || !settingsRef.current.enabled) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = speechLocale(languageRef.current);
    utterance.rate = settingsRef.current.rate;
    window.speechSynthesis.speak(utterance);
  }, []);

  const updateSettings = useCallback((patch: Partial<ReadAloudSettings>) => {
    changedBeforeLoad.current = true;
    setSettings(current => ({ ...current, ...patch }));
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(READ_ALOUD_STORAGE_KEY)
      .then(raw => {
        if (active && !changedBeforeLoad.current) setSettings(parseReadAloudSettings(raw));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (loaded) void AsyncStorage.setItem(READ_ALOUD_STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
  }, [loaded, settings]);

  // Turning the feature off always cuts off speech already in progress.
  useEffect(() => {
    if (wasEnabled.current && !settings.enabled) stop();
    wasEnabled.current = settings.enabled;
  }, [settings.enabled, stop]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    function getReadAloudTarget(target: EventTarget | null): { element: HTMLElement; text: string } | null {
      const node = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!node) return null;
      const element = node.closest('button, a, label, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="radio"]') as HTMLElement | null;
      if (!element || element.closest('[data-read-aloud-ignore="true"], [aria-hidden="true"]')) return null;
      if (element.getAttribute('aria-disabled') === 'true') return null;

      const name = (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').replace(/\s+/g, ' ').trim();
      if (!name) return null;
      const descriptionIds = (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      const descriptions = descriptionIds
        .map(id => document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? '')
        .filter(description => description && description !== name);
      return { element, text: [name, ...descriptions].join('. ').slice(0, 360) };
    }

    function handleClick(event: MouseEvent) {
      const target = getReadAloudTarget(event.target);
      if (target) speak(target.text);
    }

    function handlePointerOver(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || !settingsRef.current.hoverEnabled || !settingsRef.current.enabled) return;
      const target = getReadAloudTarget(event.target);
      if (!target) return;
      if (event.relatedTarget instanceof Node && target.element.contains(event.relatedTarget)) return;
      speak(target.text);
    }

    document.addEventListener('click', handleClick, true);
    document.addEventListener('pointerover', handlePointerOver, true);
    return () => {
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('pointerover', handlePointerOver, true);
    };
  }, [speak]);

  const value = useMemo(() => ({ settings, available, updateSettings, speak, stop }), [settings, available, updateSettings, speak, stop]);
  return <ReadAloudContext.Provider value={value}>{children}</ReadAloudContext.Provider>;
}

export function useReadAloud(): ReadAloudContextValue {
  const context = useContext(ReadAloudContext);
  if (!context) throw new Error('useReadAloud must be used inside <ReadAloudProvider>');
  return context;
}