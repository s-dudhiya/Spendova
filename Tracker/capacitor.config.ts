import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.Spendova.app',
  appName: 'Spendova',
  webDir: 'dist',
  server: {
    hostname: 'spendova.vercel.app',
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',           // white icons on dark background
      backgroundColor: '#00000000', // transparent
    },
    SplashScreen: {
      launchShowDuration: 0,
    },
  },
};

export default config;
