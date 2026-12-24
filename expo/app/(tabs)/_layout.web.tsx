import { Tabs } from 'expo-router/js-tabs';
import { SymbolView } from 'expo-symbols';
import { FloatingTabBar } from '@/components/floating-tab-bar';
import { tabs } from '@/lib/tabs';
import { useThemeColors } from '@/lib/theme';
export default function TabLayout() {
  const c = useThemeColors();
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.primary }} tabBar={props => <FloatingTabBar {...props} />}>
    {tabs.map(tab => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title, tabBarIcon: ({ color, size }) => <SymbolView name={{ web: tab.web }} tintColor={color} size={size} /> }} />)}
  </Tabs>;
}
