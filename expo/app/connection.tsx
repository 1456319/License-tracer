import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { GlassButton } from '@/components/ui/GlassButton';
import { Icon, Page, SectionTitle } from '@/components/inspection-ui';
import { useThemeColors } from '@/lib/theme';
export default function ConnectionScreen() {
  const c = useThemeColors();
  return <Page><View className="px-margin gap-group pt-inset">
    <View className="bg-secondary rounded-hero w-[80px] h-[80px] items-center justify-center"><Icon name="iphone" size={36} color={c.primary} /></View>
    <View className="gap-item"><Text className="text-[28px] leading-[34px] font-semibold text-foreground">{'The interface is ready.\nThe engine is next.'}</Text><Text className="text-[15px] leading-[23px] text-muted-foreground">This version explores bundled example methods. It does not read installed apps, scan APKs, or request root access.</Text></View>
    <View><SectionTitle title="Needed for real Android analysis" />{[
      ['1', 'Native APK reader', 'Connect MP Manager’s Java and native APK tools to load DEX and resources.'],
      ['2', 'Method evidence engine', 'Build static references and source mappings. Obfuscation and native code can limit coverage; no tool can promise to find every path.'],
      ['3', 'Explicit root permission', 'A rooted Android device must authorize privileged access. Nothing here currently runs as root.'],
    ].map(([number, title, description]) => <View key={number} className="flex-row gap-inset py-inset"><View className="w-[32px] h-[32px] rounded-control bg-secondary items-center justify-center"><Text className="text-[13px] text-primary font-semibold">{number}</Text></View><View className="flex-1 gap-stack"><Text className="text-[15px] text-foreground font-semibold">{title}</Text><Text className="text-[13px] text-muted-foreground leading-[21px]">{description}</Text></View></View>)}</View>
    <View className="bg-muted p-inset rounded-card gap-stack"><Text className="text-[15px] text-foreground font-medium">Read-only by design</Text><Text className="text-[13px] leading-[21px] text-muted-foreground">For apps you own or are authorized to inspect. This demo does not bypass licensing, modify protections, or analyze cryptographic checks.</Text></View>
    <GlassButton label="Return to sample workspace" prominent fullWidth onPress={() => router.navigate('/(tabs)/inspect')} />
  </View></Page>;
}
