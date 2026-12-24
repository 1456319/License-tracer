import Constants from 'expo-constants';
import { Linking, Pressable, Text, View } from 'react-native';
import { Page, Icon, SectionTitle } from '@/components/inspection-ui';
import { useThemeColors } from '@/lib/theme';
import { nativeInspection, nativeUnavailableReason } from '@/lib/native-inspection';
import { useToast } from '@/components/ui/Toast';

export default function AboutScreen() {
  const c = useThemeColors();
  const toast = useToast();
  return <Page><View className="px-margin gap-group pt-inset">
    <View className="flex-row gap-item items-center">
      <Icon name="scope" color={c.primary} size={32} />
      <Text className="text-[26px] font-semibold text-foreground">Method Trace {Constants.expoConfig?.version}</Text>
    </View>
    <View>
      <SectionTitle title="Inspect a package" />
      <Text className="text-[15px] text-muted-foreground leading-[23px]">{nativeInspection
        ? 'Import an APK or select a visible, readable installed app. The Android scanner indexes direct references to selected billing, licensing and exit APIs in DEX bytecode.'
        : nativeUnavailableReason}</Text>
    </View>
    <View>
      <SectionTitle title="How to read the evidence" />
      <Text className="text-[15px] text-muted-foreground leading-[23px]">Each finding represents one instruction. A method can contain several. Offsets are measured in DEX code units. Debug lines are optional. Direct callers are independent references. They do not establish a runtime sequence, a failed license check or a crash.</Text>
    </View>
    <View>
      <SectionTitle title="Limits and privacy" />
      <Text className="text-[15px] text-muted-foreground leading-[23px]">Use only apps you own or are authorized to inspect. Reports and bookmarks stay on this device. Examples contain invented source code. Real reports show static references. This app does not modify APKs, decompile Java, analyze cryptographic checks or trace runtime behavior.</Text>
    </View>
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL('https://github.com/1456319/License-tracer').catch(() => toast.show({ message: 'Could not open GitHub.' }))} className="min-h-[52px] rounded-control bg-secondary px-inset flex-row items-center gap-item">
      <Text className="flex-1 text-[15px] text-primary font-semibold">Project on GitHub</Text>
      <Icon name="arrow.up.right" android="open_in_new" size={20} color={c.primary} />
    </Pressable>
  </View></Page>;
}
