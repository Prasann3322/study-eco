import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.studyeco.app',
  appName: 'Study Eco',
  webDir: 'dist',
  plugins: {
    PushNotifications: {
      presentationOptions: ['alert', 'sound', 'banner', 'list'],
    },
    LocalNotifications: { smallIcon: 'ic_studyeco_notification' },
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
  }
};

export default config;
