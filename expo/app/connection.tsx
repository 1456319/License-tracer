import { Text, View } from 'react-native';
import { AnalysisActions, AnalysisButton } from '@/components/analysis-actions';
import { Icon, Page, SectionTitle } from '@/components/inspection-ui';
import { checkRoot, useInspection } from '@/lib/inspection';
import { nativeInspection, rootLabels } from '@/lib/native-inspection';
import { useThemeColors } from '@/lib/theme';

export default function ConnectionScreen() {
  const c = useThemeColors();
  const state = useInspection();
  const device = nativeInspection?.device();
  return <Page><View className="px-margin gap-group pt-inset">
    <View className="gap-item">
      <Icon name="scope" size={36} color={c.primary} />
      <Text className="text-[26px] font-semibold text-foreground">{device ? 'Android engine connected' : 'Android engine unavailable'}</Text>
      {device ? <Text className="text-muted-foreground">{device.manufacturer} · {device.model} · Android API {device.apiLevel}</Text> : null}
      <Text className="text-[15px] leading-[22px] text-muted-foreground">Inspect apps you own or are authorized to review. The scanner reads local DEX files without running or changing the app. Scans use ordinary Android permissions.</Text>
    </View>
    <AnalysisActions />
    {device ? <View className="gap-item">
      <SectionTitle title="Optional root check" />
      <Text className="text-[14px] leading-[21px] text-muted-foreground">This asks your root manager to run only “su -c id”. It may open a permission prompt. Declining has no effect on scanning. The result lasts for this session.</Text>
      <Text accessibilityLiveRegion="polite" className="text-foreground font-semibold">{rootLabels[state.root]}</Text>
      <AnalysisButton label="Request root check" secondary disabled={state.scanning || state.root === 'checking'} onPress={() => { void checkRoot(); }} />
    </View> : null}
  </View></Page>;
}
