import type { ResolvedProject } from '../core/types.js';
import type { GeneratedFile } from './generate.js';
import type { VendorFile } from './sdk.js';

export interface CodegenBackend {
  id: string;
  render(r: ResolvedProject): GeneratedFile[];
  vendorFiles(r: ResolvedProject): VendorFile[];
}

const backends = new Map<string, CodegenBackend>();

export function registerCodegenBackend(backend: CodegenBackend): void {
  backends.set(backend.id, backend);
}

export function getCodegenBackend(id: string): CodegenBackend | undefined {
  return backends.get(id);
}
