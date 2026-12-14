import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../utils/api';
import { useAuth } from './AuthContext';
import { applyPreferences, getCurrency, getLanguage, Language } from '../utils/i18n';

interface PreferencesContextType {
  language: Language;
  currency: string;
  setLanguage: (language: Language) => Promise<void>;
  setCurrency: (currency: string) => Promise<void>;
}

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);
const STORAGE_KEY = 'preferences';

/**
 * Language and currency. Kept on the phone (so the login screen is in the right language)
 * and in the user's account (so they follow the user to a new phone).
 * Changing either one redraws every screen.
 */
export const PreferencesProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [ready, setReady] = useState(false);
  const [state, setState] = useState({ language: getLanguage(), currency: getCurrency() });

  const update = (next: { language?: Language | null; currency?: string | null }) => {
    applyPreferences(next);
    const value = { language: getLanguage(), currency: getCurrency() };
    setState(value);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(value)).catch(() => {});
  };

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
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
    update(patch);
    if (user) {
      try {
        await api.put('/auth/preferences', patch);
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
