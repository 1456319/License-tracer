import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places.
// Idea: a circuit inspection station that follows evidence to one exact method.
export const palette = {
  "light": {
    "background": "#F5F7F6",
    "foreground": "#18251F",
    "card": "#FFFFFF",
    "cardForeground": "#18251F",
    "primary": "#146C50",
    "primaryForeground": "#FFFFFF",
    "secondary": "#E3EDE7",
    "secondaryForeground": "#194F3C",
    "muted": "#EBEFEC",
    "mutedForeground": "#59675F",
    "destructive": "#B32F3D",
    "destructiveForeground": "#FFFFFF",
    "border": "#E1E7E3",
    "input": "#EAEFEB",
    "terminal": "#142B22",
    "terminalForeground": "#E5F4EB",
    "signal": "#A6F3C5",
    "terminalMuted": "#A3BCAE"
  },
  "dark": {
    "background": "#101713",
    "foreground": "#ECF2ED",
    "card": "#1A231D",
    "cardForeground": "#ECF2ED",
    "primary": "#A6F3C5",
    "primaryForeground": "#143A29",
    "secondary": "#263A2D",
    "secondaryForeground": "#BDE7CA",
    "muted": "#222E26",
    "mutedForeground": "#A6B4A9",
    "destructive": "#FFA3AA",
    "destructiveForeground": "#581B25",
    "border": "#2A372E",
    "input": "#202D24",
    "terminal": "#1A3427",
    "terminalForeground": "#E5F4EB",
    "signal": "#A6F3C5",
    "terminalMuted": "#A3BCAE"
  }
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
