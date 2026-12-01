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
import * as SystemUI from 'expo-system-ui';
import { useEffect, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useSession } from '@/data/hooks';
import { OverlayProvider } from '@/state/overlays';
import { brand, makeStyles, ThemeProvider, useColors, useScheme, useThemePreference } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// The app is Arabic-only for now. Native builds force RTL through the
// expo-localization plugin; the browser needs the document direction set.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.dir = 'rtl';
  document.documentElement.lang = 'ar';
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false } },
});

function Shell() {
  const colors = useColors();
  const scheme = useScheme();
  const theme = useThemePreference();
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
  // The stored appearance is waited for as well, so the first screen never
  // shows in one theme and then flips to the other.
  const booted = (fontsLoaded || !!fontError) && ready && theme.ready;

  useEffect(() => {
    if (booted) SplashScreen.hideAsync().catch(() => {});
  }, [booted]);

  // Continues the splash screen, which looks the same in both themes.
  if (!booted) return <View style={{ flex: 1, backgroundColor: brand.wine }} />;

  return (
    <OverlayProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="owner" options={{ animation: 'fade' }} />
      </Stack>
    </OverlayProvider>
  );
}

/** The page the app sits on, including the part of it that React does not draw. */
function Frame({ children }: { children: ReactNode }) {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();

  useEffect(() => {
    if (Platform.OS === 'web') {
      document.body.style.backgroundColor = colors.sandDeep;
      // Scrollbars, autofill and whatever else the browser draws by itself.
      document.documentElement.style.colorScheme = scheme;
    } else {
      // The native window shows between screens during transitions and behind the keyboard.
      SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
    }
  }, [colors, scheme]);

  return (
    <View style={styles.page}>
      <View style={styles.frame}>{children}</View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <Frame>
            <Shell />
          </Frame>
        </QueryClientProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}

const useStyles = makeStyles((colors) => ({
  page: { flex: 1, backgroundColor: Platform.OS === 'web' ? colors.sandDeep : colors.bg, alignItems: 'center' },
  // On a wide browser window the app keeps a phone-sized column.
  frame: { flex: 1, width: '100%', maxWidth: 520, backgroundColor: colors.bg, overflow: 'hidden' },
}));
