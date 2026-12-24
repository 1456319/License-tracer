import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
export const tabs: { name: string; title: string; sf: { default: SFSymbol; selected: SFSymbol }; md: AndroidSymbol; web: AndroidSymbol }[] = [
  { name: 'inspect', title: 'Inspect', sf: { default: 'scope', selected: 'scope' }, md: 'frame_inspect', web: 'frame_inspect' },
  { name: 'findings', title: 'Findings', sf: { default: 'list.bullet.rectangle', selected: 'list.bullet.rectangle.fill' }, md: 'account_tree', web: 'account_tree' },
  { name: 'library', title: 'Library', sf: { default: 'square.stack.3d.up', selected: 'square.stack.3d.up.fill' }, md: 'deployed_code', web: 'deployed_code' },
  { name: 'settings', title: 'Settings', sf: { default: 'gearshape', selected: 'gearshape.fill' }, md: 'settings', web: 'settings' },
];
