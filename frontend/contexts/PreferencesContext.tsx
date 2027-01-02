import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../utils/api';
import { useAuth } from './AuthContext';
import { applyAmountsHidden, applyPreferences, areAmountsHidden, getCurrency, getLanguage, Language } from '../utils/i18n';

interface PreferencesContextType {
  language: Language;
  currency: string;
  setLanguage: (language: Language) => Promise<void>;
  setCurrency: (currency: string) => Promise<void>;
  /** Amounts shown as dots. A screen that shows amounts calls usePreferences() so it redraws when this changes. */
  amountsHidden: boolean;
  setAmountsHidden: (hidden: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);
const STORAGE_KEY = 'preferences';
const HIDDEN_KEY = 'amountsHidden';

/**
 * Language and currency. Kept on the phone (so the login screen is in the right language)
 * and in the user's account (so they follow the user to a new phone).
 * Changing either one redraws every screen.
 */
export const PreferencesProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [ready, setReady] = useState(false);
  const [state, setState] = useState({ language: getLanguage(), currency: getCurrency() });
  const [amountsHidden, setHidden] = useState(areAmountsHidden());

  const setAmountsHidden = (hidden: boolean) => {
    applyAmountsHidden(hidden);
    setHidden(hidden);
    AsyncStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0').catch(() => {});
  };

  const update = (next: { language?: Language | null; currency?: string | null }) => {
    applyPreferences(next);
    const value = { language: getLanguage(), currency: getCurrency() };
    setState(value);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(value)).catch(() => {});
  };

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(HIDDEN_KEY)])
      .then(([saved, hidden]) => {
        if (hidden === '1') setAmountsHidden(true);
        if (saved) update(JSON.parse(saved));
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  // The account's settings win once the user is signed in
  useEffect(() => {
    if (user && (user.language || user.currency)) {
      update({ language: user.language, currency: user.currency });
    }
  }, [user?.id, user?.language, user?.currency]);

  const save = async (patch: { language?: Language; currency?: string }) => {
    // The server may refuse a new currency, because old amounts would become false
    if (user && patch.currency) await api.put('/auth/preferences', { currency: patch.currency });
    update(patch);
    if (user && patch.language) {
      try {
        await api.put('/auth/preferences', { language: patch.language });
      } catch (error) {
        console.log('Saving preferences failed:', error);
      }
    }
  };

  if (!ready) return null;
  return (
    <PreferencesContext.Provider
      value={{
        ...state,
        setLanguage: (language) => save({ language }),
        setCurrency: (currency) => save({ currency }),
        amountsHidden,
        setAmountsHidden,
      }}
    >
      {/* A new key redraws every screen in the new language or currency */}
      <React.Fragment key={`${state.language}-${state.currency}`}>{children}</React.Fragment>
    </PreferencesContext.Provider>
  );
};

export const usePreferences = () => {
  const context = useContext(PreferencesContext);
  if (context === undefined) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return context;
};
