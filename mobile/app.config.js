const fs = require('fs');
const path = require('path');

// Firebase config for push. Never committed: a local file, or a file variable on EAS Build.
function googleServicesFile() {
  const file = process.env.GOOGLE_SERVICES_JSON || './google-services.json';
  return fs.existsSync(path.resolve(__dirname, file)) ? file : undefined;
}

module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  const googleServices = googleServicesFile();
  return {
    ...config,
    android: { ...config.android, ...(googleServices ? { googleServicesFile: googleServices } : {}) },
    // Android is autolinked. The non-Firebase plugin only adds the iOS URL scheme.
    plugins: [
      ...(config.plugins || []),
      '@react-native-community/datetimepicker',
      ['expo-notifications', { defaultChannel: 'default' }],
      ...(iosClientId ? [[
        '@react-native-google-signin/google-signin',
        { iosUrlScheme: `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}` },
      ]] : []),
    ],
  };
};
