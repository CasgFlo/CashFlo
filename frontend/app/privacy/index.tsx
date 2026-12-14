import React from 'react';
import { LegalScreen } from '../../components/LegalScreen';
import { privacyPolicy } from '../../locales/legal';
import { getLanguage } from '../../utils/i18n';

export default function PrivacyPolicy() {
  return <LegalScreen doc={privacyPolicy(getLanguage())} />;
}
