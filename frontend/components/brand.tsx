import React from 'react';
import { TextStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { t } from '../utils/i18n';

/** The typeface of the Cashflo wordmark, for titles and the main amount. Set no fontWeight with it. */
export const BRAND_FONT = 'BricolageGrotesque_800ExtraBold';
export const brandText: TextStyle = { fontFamily: BRAND_FONT };

/** The F mark on its rounded tile, the same drawing as the app icon. */
export function LogoTile({ size = 40, background, mark }: { size?: number; background: string; mark: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 750 750" accessibilityLabel={t('Logo Cashflo')}>
      <Rect width={750} height={750} rx={210} fill={background} />
      <Path fill={mark} d="M216 148H590L568 247H317V307H492V399H317V539L216 602Z" />
    </Svg>
  );
}
