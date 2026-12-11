import React, { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { registerRootComponent } from 'expo';
import { applyThemeToColors, loadSavedTheme } from './src/theme/hotelTheme';

// Cap system font scaling so enlarged Android display/font settings never clip badges, buttons, or pills
if ((Text as any).defaultProps == null) {
  (Text as any).defaultProps = {};
}
(Text as any).defaultProps.maxFontSizeMultiplier = 1.1;

if ((TextInput as any).defaultProps == null) {
  (TextInput as any).defaultProps = {};
}
(TextInput as any).defaultProps.maxFontSizeMultiplier = 1.1;

// Apply the hotel's saved colours before the screens (and their styles) are loaded.
function Root() {
  const [App, setApp] = useState<React.ComponentType | null>(null);
  useEffect(() => {
    loadSavedTheme()
      .then(applyThemeToColors)
      .catch(() => {})
      .finally(() => setApp(() => require('./App').default));
  }, []);
  return App ? React.createElement(App) : React.createElement(View, { style: { flex: 1, backgroundColor: '#F9F8F4' } });
}

registerRootComponent(Root);
