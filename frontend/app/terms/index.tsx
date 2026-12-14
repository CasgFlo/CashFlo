import React from 'react';
import { LegalScreen } from '../../components/LegalScreen';
import { termsOfService } from '../../locales/legal';
import { getLanguage } from '../../utils/i18n';

export default function TermsOfService() {
  return <LegalScreen doc={termsOfService(getLanguage())} />;
}
