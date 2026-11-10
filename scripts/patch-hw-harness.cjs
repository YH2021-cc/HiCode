const fs = require('fs');
const path = require('path');
const root = 'E:/test/f103zet6-matrix';
const cases = fs.readdirSync(root).filter((name) => fs.existsSync(path.join(root, name, `${name}.mgproj`)));
for (const name of cases) {
  const file = path.join(root, name, 'Core/Src/main.c');
  if (!fs.existsSync(file)) continue;
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes('test_uart_init')) continue;
  const harness = `#include <stdint.h>
static void test_uart_init(void)
{
    RCC->APB2ENR |= RCC_APB2ENR_IOPAEN | RCC_APB2ENR_USART1EN;
    GPIOA->CRH = (GPIOA->CRH & ~0x00000FF0U) | 0x000004B0U;
    USART1->BRR = 625U;
    USART1->CR1 = USART_CR1_TE | USART_CR1_RE | USART_CR1_UE;
}
static void test_putc(char c)
{
    while ((USART1->SR & USART_SR_TXE) == 0U) { }
    USART1->DR = (uint16_t)c;
}
static void test_print(const char *s)
{
    while (*s) test_putc(*s++);
}
`;
  s = s.replace('/* USER CODE BEGIN Includes */', '/* USER CODE BEGIN Includes */\n' + harness);
  s = s.replace(
    '/* USER CODE BEGIN 2 */\n    /* USER CODE END 2 */',
    `/* USER CODE BEGIN 2 */\n    test_uart_init();\n    test_print("F103:${name}\\r\\n");\n    /* USER CODE END 2 */`,
  );
  s = s.replace(
    '/* USER CODE BEGIN 3 */\n        /* USER CODE END 3 */',
    `/* USER CODE BEGIN 3 */\n        test_print("alive:${name}\\r\\n");\n        RCC->APB2ENR |= RCC_APB2ENR_IOPBEN;\n        GPIOB->CRL = (GPIOB->CRL & ~0xFU) | 0x2U;\n        GPIOB->ODR ^= 1U;\n        for (volatile uint32_t d = 0; d < 1500000U; ++d) { __NOP(); }\n        /* USER CODE END 3 */`,
  );
  fs.writeFileSync(file, s, 'utf8');
  console.log('patched', name);
}
