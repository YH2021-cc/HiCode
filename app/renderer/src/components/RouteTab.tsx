import { createContext, useContext, type ComponentProps } from 'react';
import DmaConfig from './DmaConfig';
import NvicConfig from './NvicConfig';

type Editor = ComponentProps<typeof NvicConfig> & ComponentProps<typeof DmaConfig>;
export const RouteContext = createContext<Editor | null>(null);
export function RouteTab({ type }: { type: 'dma' | 'nvic' }) {
  const ctx = useContext(RouteContext);
  if (!ctx) return null;
  return type === 'dma' ? <DmaConfig {...ctx} /> : <NvicConfig {...ctx} />;
}
