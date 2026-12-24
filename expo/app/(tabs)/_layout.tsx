import { NativeTabs } from 'expo-router/native-tabs';
import { tabs } from '@/lib/tabs';
import { useThemeColors } from '@/lib/theme';
import { usePlatformTabsOptions } from '@/components/native';
export default function TabLayout() {
  const c = useThemeColors();
  const options = usePlatformTabsOptions();
  return <NativeTabs {...options} tintColor={c.primary} indicatorColor={c.secondary} labelVisibilityMode="labeled">
    {tabs.map(tab => <NativeTabs.Trigger key={tab.name} name={tab.name}>
      <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
      <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
    </NativeTabs.Trigger>)}
  </NativeTabs>;
}
