import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import { join } from 'node:path';
import { repoRoot } from './paths.js';

interface AjvError {
  instancePath?: string;
  message?: string;
}

type ValidateFunction = ((data: unknown) => boolean) & { errors?: AjvError[] | null };

export type SchemaKind = 'pack' | 'device' | 'ip' | 'clock' | 'project';

const SCHEMA_FILES: Record<SchemaKind, string> = {
  pack: 'pack.schema.json',
  device: 'device.schema.json',
  ip: 'ip.schema.json',
  clock: 'clock.schema.json',
  project: 'project.schema.json',
};

const ajv = new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
const validators = new Map<SchemaKind, ValidateFunction>();
let initialized: Promise<void> | null = null;

async function init(): Promise<void> {
  if (initialized) return initialized;
  initialized = (async () => {
    for (const [kind, file] of Object.entries(SCHEMA_FILES) as Array<[SchemaKind, string]>) {
      const raw = JSON.parse(await readFile(join(repoRoot, 'schemas', file), 'utf8')) as object;
      validators.set(kind, ajv.compile(raw));
    }
  })();
  return initialized;
}

export class SchemaError extends Error {
  constructor(
    message: string,
    readonly file: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'SchemaError';
  }
}

export async function readJson<T = unknown>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

/** 读取并校验 JSON；失败时抛出带字段路径的 SchemaError */
export async function readValidated<T>(kind: SchemaKind, file: string): Promise<T> {
  await init();
  const data = await readJson(file);
  const validate = validators.get(kind)!;
  if (!validate(data)) {
    const details = (validate.errors ?? []).map(
      (e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim(),
    );
    throw new SchemaError(`schema 校验失败: ${file}`, file, details);
  }
  return data as T;
}

export async function validateData(kind: SchemaKind, data: unknown): Promise<string[]> {
  await init();
  const validate = validators.get(kind)!;
  if (validate(data)) return [];
  return (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim());
}
