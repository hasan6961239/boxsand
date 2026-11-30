import {
  Alexandria_500Medium,
  Alexandria_600SemiBold,
  Alexandria_700Bold,
} from '@expo-google-fonts/alexandria';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useSession } from '@/data/hooks';
import { OverlayProvider } from '@/state/overlays';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// The app is Arabic-only for now. Native builds force RTL through the
// expo-localization plugin; the browser needs the document direction set.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.dir = 'rtl';
  document.documentElement.lang = 'ar';
  document.body.style.backgroundColor = colors.sandDeep;
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false } },
});

function Shell() {
  const [fontsLoaded, fontError] = useFonts({
    Alexandria_500Medium,
    Alexandria_600SemiBold,
    Alexandria_700Bold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
  });
  const { ready } = useSession();
  // A font that fails to load must not strand the user on the splash screen.
  const booted = (fontsLoaded || !!fontError) && ready;

  useEffect(() => {
    if (booted) SplashScreen.hideAsync().catch(() => {});
  }, [booted]);

  if (!booted) return <View style={{ flex: 1, backgroundColor: colors.primary }} />;

  return (
    <OverlayProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="owner" options={{ animation: 'fade' }} />
      </Stack>
    </OverlayProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <View style={styles.page}>
          <View style={styles.frame}>
            <Shell />
          </View>
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Platform.OS === 'web' ? colors.sandDeep : colors.bg, alignItems: 'center' },
  // On a wide browser window the app keeps a phone-sized column.
  frame: { flex: 1, width: '100%', maxWidth: 520, backgroundColor: colors.bg, overflow: 'hidden' },
});
