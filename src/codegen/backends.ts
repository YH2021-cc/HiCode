import type { ResolvedProject } from '../core/types.js';
import type { GeneratedFile } from './generate.js';
import type { VendorFile } from './sdk.js';

export type NativeSpl = {crc?:string; iwdg?:string; wwdg?:string;
  f0?:Record<string,string>;
  memory?: {header:string;source:string};
  lvConf?:string;
  tickChecked?:boolean;
  tick?: {ticks:number;prescaler:number;irq?:string};
};

export interface CodegenBackend {
  id: string;
  render(r: ResolvedProject, nativeSpl?: NativeSpl): GeneratedFile[];
  vendorFiles(r: ResolvedProject): VendorFile[];
}

const backends = new Map<string, CodegenBackend>();

export function registerCodegenBackend(backend: CodegenBackend): void {
  backends.set(backend.id, backend);
}

export function getCodegenBackend(id: string): CodegenBackend | undefined {
  return backends.get(id);
}
