// Gesture handler must load before navigation modules (Expo Router requirement).
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "../global.css";
import Constants from "expo-constants";
import { router, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colorScheme } from "nativewind";
import { ReduceMotionSync } from "../lib/motion";
import { useEffect, useLayoutEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { inspectPluginFile, useInspection } from "../lib/inspection";
import { nativeInspection } from "../lib/native-inspection";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { platformStackOptions } from "../components/native/stackOptions";
import { navigationThemes, useAppColorScheme, useThemeColors } from "../lib/theme";
import { ToastHost } from "../components/ui/Toast";

// Only Quick view has a document; the phone's type check has no DOM types.
declare const document: {
  documentElement: { classList: { toggle(token: string, force?: boolean): void } };
};

const userInterfaceStyle = Constants.expoConfig?.userInterfaceStyle ?? "light";

// The plugin receives a short-lived grant in a separate Android activity. Check
// for its one-shot import on startup, resume, or completion of a concurrent scan.
function PluginImport() {
  const { loaded, scanning, patching, root } = useInspection();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || scanning || patching || root === "checking") return;
    const consume = () => {
      const token = nativeInspection?.pendingPluginFile?.();
      if (!token || token === last.current) return;
      last.current = token;
      router.navigate("/(tabs)/inspect");
      void inspectPluginFile(token);
    };
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") consume();
    });
    if (AppState.currentState !== "background") consume();
    return () => subscription.remove();
  }, [loaded, scanning, patching, root]);
  return null;
}

export default function RootLayout() {
  const scheme = useAppColorScheme();
  const colors = useThemeColors();

  useLayoutEffect(() => {
    // Native applies app.json's userInterfaceStyle itself; on web nothing reads it, so seed NativeWind's store.
    if (Platform.OS !== "web") return;
    colorScheme.set(userInterfaceStyle === "automatic" ? "system" : userInterfaceStyle);
  }, []);

  useLayoutEffect(() => {
    // NativeWind's web store follows the OS while unpinned but only toggles <html>'s `dark` class from set().
    if (Platform.OS !== "web") return;
    document.documentElement.classList.toggle("dark", scheme === "dark");
  }, [scheme]);

  return (
    // Native gesture components need this root, and Expo Router does not provide it.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider value={navigationThemes[scheme]}>
          <ReduceMotionSync />
          <StatusBar style="auto" />
          <Stack
            screenOptions={{
              headerShown: false,
              ...platformStackOptions,
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="method/[id]" options={{ headerShown: true, title: "Method evidence", headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background } }} />
            <Stack.Screen name="installed" options={{ headerShown: true, title: "Installed apps" }} />
            <Stack.Screen name="connection" options={{ headerShown: true, title: "Android connection", headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background } }} />
            <Stack.Screen name="about" options={{ headerShown: true, title: "About Method Trace", headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background } }} />
          </Stack>
          {Platform.OS === "android" ? <PluginImport /> : null}
          <ToastHost />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
