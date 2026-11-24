import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.beatchis.app',
  appName: 'Beatchis',
  webDir: 'dist',
  ios: {
    contentInset: 'automatic',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    LocalNotifications: {
      presentationOptions: ['list'],
    },
  },
};

export default config;
