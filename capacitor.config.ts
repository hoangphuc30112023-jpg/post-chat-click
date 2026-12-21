import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.postchatclick.app',
  appName: 'Post Chat Click',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
