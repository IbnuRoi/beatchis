import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.beatchis.app',
  appName: 'Beatchis',
  webDir: 'dist',
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
  },
  server: {
    androidScheme: 'https',
    allowNavigation: ['beatchis.beatchis.workers.dev'],
  },
  plugins: {
    LocalNotifications: {
      presentationOptions: ['list'],
    },
  },
};

export default config;
