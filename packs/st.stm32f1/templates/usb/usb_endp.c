/**
  ******************************************************************************
  * @file    usb_endp.c
  * @author  MCD Application Team
  * @version V4.1.0
  * @date    26-May-2017
  * @brief   Endpoint routines
  ******************************************************************************
  * @attention
  *
  * <h2><center>&copy; COPYRIGHT(c) 2017 STMicroelectronics</center></h2>
  *
  * Redistribution and use in source and binary forms, with or without modification,
  * are permitted provided that the following conditions are met:
  *   1. Redistributions of source code must retain the above copyright notice,
  *      this list of conditions and the following disclaimer.
  *   2. Redistributions in binary form must reproduce the above copyright notice,
  *      this list of conditions and the following disclaimer in the documentation
  *      and/or other materials provided with the distribution.
  *   3. Neither the name of STMicroelectronics nor the names of its contributors
  *      may be used to endorse or promote products derived from this software
  *      without specific prior written permission.
  *
  * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
  * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
  * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
  * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
  * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
  * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
  * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
  * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
  * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
  * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
  *
  ******************************************************************************
  */


/* Includes ------------------------------------------------------------------*/
#include "hw_config.h"
#include "usb_lib.h"
#include "usb_pwr.h"
#include "stl_usb.h"
/* Private typedef -----------------------------------------------------------*/
/* Private define ------------------------------------------------------------*/
/* Private macro -------------------------------------------------------------*/
/* Private variables ---------------------------------------------------------*/
__IO uint8_t PrevXferComplete = 1;

/* Private function prototypes -----------------------------------------------*/
/* Private functions ---------------------------------------------------------*/
uint8_t USB_LastReport[USB_IN_SIZE + 1];
#define USB_IsConfigured() (bDeviceState == CONFIGURED)
#define USB_PacketLimit() USB_IN_SIZE
static void USB_SendEndpoint(uint8_t *data, uint16_t length)
{
  if (length) UserToPMABufferCopy(data, ENDP1_TXADDR, length);
  SetEPTxCount(ENDP1, length);
  SetEPTxValid(ENDP1);
}

/* USB_PACKET_ENGINE */

#if USB_CDC || USB_CUSTOM
/* HiCode USB OUT hook, not an SPL API. Runs in USB IRQ context even on queue overflow.
 * data is valid for length bytes only during this call. Copy before returning and never block. */
void USB_ReceiveCallback(uint8_t *data, uint16_t length)
{
  (void)data;
  (void)length;
  /* USER CODE BEGIN USB_RX */
  /* USER CODE END USB_RX */
}
#if USB_CDC
/* ST USB-FS CDC OUT interrupt. Read the packet and rearm endpoint 3. */
void EP3_OUT_Callback(void)
{
  enum { ep = ENDP3, addr = ENDP3_RXADDR };
#else
/* ST USB-FS custom HID OUT interrupt. Read the packet and rearm endpoint 1. */
void EP1_OUT_Callback(void)
{
  enum { ep = ENDP1, addr = ENDP1_RXADDR };
#endif
  static uint8_t buffer[USB_OUT_SIZE + 1];
  uint16_t size = GetEPRxCount(ep);
  if (size <= USB_OUT_SIZE) {
    PMAToUserBufferCopy(buffer, addr, size);
    USB_OutReceived(buffer, size);
  }
  SetEPRxValid(ep);
}
#endif
/* ST USB-FS transfer complete interrupt. Advance the HiCode transmit queue. */
void EP1_IN_Callback(void)
{
  USB_InComplete();
}

/************************ (C) COPYRIGHT STMicroelectronics *****END OF FILE****/

