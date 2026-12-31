import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFiles } from '../src/codegen/writer.js';
import { extractUserRegions, mergeUserRegions } from '../src/codegen/writer.js';

const previous = `int main(void)
{
    STL_Clock_Init();
    /* mgcode:user:begin main-loop */
    while (1) { do_work(); }
    /* mgcode:user:end main-loop */
}
`;

const next = `int main(void)
{
    STL_Clock_Init();
    STL_GPIO_Init();
    /* mgcode:user:begin main-loop */
    for (;;) { }
    /* mgcode:user:end main-loop */
}
`;

describe('受管文件合并', () => {
  it('提取用户区间', () => {
    const regions = extractUserRegions(previous);
    expect(regions.get('main-loop')).toContain('do_work()');
  });

  it('重新生成时保留用户代码', () => {
    const merged = mergeUserRegions(next, previous);
    expect(merged).toContain('STL_GPIO_Init();'); // 生成器新增的调用
    expect(merged).toContain('while (1) { do_work(); }'); // 用户代码
    expect(merged).not.toContain('for (;;) { }'); // 模板默认内容被替换
  });

  it('保留 CubeMX USER CODE 区间', () => {
    const old = '/* USER CODE BEGIN 3 */\nuser_task();\n/* USER CODE END 3 */';
    const fresh = '/* USER CODE BEGIN 3 */\n/* USER CODE END 3 */';
    expect(mergeUserRegions(fresh, old)).toContain('user_task();');
  });

  it('没有用户区间时原样返回', () => {
    expect(mergeUserRegions(next, 'int x;')).toBe(next);
  });
});

describe('实际重复生成', () => {
  it('第二次生成保留用户区间和用户文件', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mgcode-regen-'));
    try {
      await mkdir(join(root, 'Core', 'Src'), { recursive: true });
      await writeFiles(root, [{ path: 'Core/Src/main.c', ownership: 'managed', content: 'int main(void){\n/* USER CODE BEGIN 2 */\n/* USER CODE END 2 */\n}' }]);
      const main = join(root, 'Core', 'Src', 'main.c');
      const edited = (await readFile(main, 'utf8')).replace('/* USER CODE BEGIN 2 */', '/* USER CODE BEGIN 2 */\nuser_setup();');
      await writeFile(main, edited, 'utf8');
      await writeFile(join(root, 'Core', 'Src', 'user_app.c'), 'void user_app(void) {}\n', 'utf8');
      await writeFiles(root, [{ path: 'Core/Src/main.c', ownership: 'managed', content: 'int main(void){\nSTL_NewCall();\n/* USER CODE BEGIN 2 */\n/* USER CODE END 2 */\n}' }]);
      const regenerated = await readFile(main, 'utf8');
      expect(regenerated).toContain('STL_NewCall();');
      expect(regenerated).toContain('user_setup();');
      expect(await readFile(join(root, 'Core', 'Src', 'user_app.c'), 'utf8')).toContain('user_app');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('ADC initialization order on disk', () => {
  it.each([
    ['ADC', ['ADC_GetCalibrationFactor', 'ADC_Cmd', 'ADC_GetFlagStatus', 'DMA_Cmd', 'ADC_DMACmd', 'ADC_StartOfConversion']],
    ['ADC1', ['ADC_Cmd', 'ADC_ResetCalibration', 'ADC_StartCalibration', 'ADC_SoftwareStartConvCmd']],
    ['ADC3', ['DMA_Cmd', 'ADC_DMACmd', 'ADC_Cmd', 'ADC_SoftwareStartConv']],
  ] as const)('preserves the SPL sequence for %s', async (id, calls) => {
    const root = await mkdtemp(join(tmpdir(), 'mgcode-adc-'));
    try {
      const path = 'Core/Src/stl_adc.c';
      const content = ['void STL_' + id + '_Init(void)', '{', ...calls.map(fn => fn + '(ADC1, ENABLE);'), '}'].join('\n');
      await writeFiles(root, [{ path, ownership: 'generated', content }]);
      const actual = await readFile(join(root, path), 'utf8');
      expect([...actual.matchAll(/^\s*((?:ADC|DMA)_\w+)\(/gm)].map(match => match[1])).toEqual(calls);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

it('refreshes only unmodified FreeRTOS stubs when switching APIs', () => {
  const region = (body: string) => `/* USER CODE BEGIN 7 */\n${body}\n/* USER CODE END 7 */`;
  const old = region('/* Infinite loop */ while (1) { osDelay(1); }');
  const fresh = old.replace('osDelay', 'vTaskDelay');
  expect(mergeUserRegions(fresh, old, true)).toBe(fresh);
  expect(mergeUserRegions(old, fresh, true)).toBe(old);
  expect(mergeUserRegions(fresh, old)).toBe(old);
  expect(mergeUserRegions(fresh, region('run_application();'), true)).toBe(region('run_application();'));
  expect(mergeUserRegions(region('(void)xTimer;'), region('(void)argument;'), true)).toBe(region('(void)xTimer;'));
});

it('leaves user callbacks and whitespace intact across repeated writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'hicode-repeat-'));
  try {
    const path = 'Core/Src/main.c';
    const content = '/* USER CODE BEGIN 0 */\n/* USER CODE END 0 */';
    const files = [{ path, ownership: 'managed' as const, content }];
    await writeFiles(root, files);
    const body = '\r\nvoid STL_EXTI_Line1_Callback(void) { }  \r\n\r\n\r\n';
    const edited = content.replace('\n', body) + '\n';
    await writeFile(join(root, path), edited);
    await writeFiles(root, files);
    await writeFiles(root, files);
    expect(await readFile(join(root, path), 'utf8')).toBe(edited);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
