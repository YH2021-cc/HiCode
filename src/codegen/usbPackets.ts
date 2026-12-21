// Included once by the device endpoint implementation. No heap or OS dependencies.
export const packetApi = `
int USB_Transmit(const uint8_t *data, uint16_t length);
int USB_TxBusy(void);
void USB_ResetTransfers(void);
#if USB_OUT_SIZE
/* HiCode USB OUT hook, not an SPL API. Runs in USB IRQ context even on queue overflow.
 * data is valid for length bytes only during this call. Copy before returning and never block. */
void USB_ReceiveCallback(uint8_t *data, uint16_t length);
/* Read one queued packet. A short buffer leaves the packet queued. */
int USB_ReadPacket(uint8_t *data, uint16_t capacity);
extern volatile uint32_t USB_RxOverruns;
#endif
`;

export const packetEngine = `
#define USB_QUEUE_DEPTH 8U
typedef struct { uint16_t length; uint8_t bytes[USB_IN_SIZE + 4]; } TxPacket;
static TxPacket txQueue[USB_QUEUE_DEPTH];
static volatile uint8_t txHead, txCount, sendingZlp;
#if USB_OUT_SIZE
typedef struct { uint16_t length; uint8_t bytes[USB_OUT_SIZE]; } RxPacket;
static RxPacket rxQueue[USB_QUEUE_DEPTH];
static volatile uint8_t rxHead, rxCount;
volatile uint32_t USB_RxOverruns;
#endif

void USB_ResetTransfers(void)
{
    txHead = txCount = sendingZlp = 0;
    PrevXferComplete = 1;
#if USB_OUT_SIZE
    rxHead = rxCount = 0;
    USB_RxOverruns = 0;
#endif
}

static void USB_StartPacket(void)
{
    TxPacket *p = &txQueue[txHead];
    unsigned i;
    PrevXferComplete = 0;
    for (i = 0; i < USB_IN_SIZE; ++i)
        USB_LastReport[i] = i < p->length ? p->bytes[i] : 0;
    USB_SendEndpoint(USB_LastReport, p->length);
}

int USB_TxBusy(void) { return txCount != 0; }

int USB_Transmit(const uint8_t *data, uint16_t length)
{
    uint32_t mask;
    unsigned i;
    TxPacket *p;
    if (!data || !length || length > USB_PacketLimit()) return 0;
    mask = __get_PRIMASK();
    __disable_irq();
    if (!USB_IsConfigured() || txCount == USB_QUEUE_DEPTH) {
        __set_PRIMASK(mask);
        return 0;
    }
    p = &txQueue[(txHead + txCount) % USB_QUEUE_DEPTH];
    p->length = length;
    for (i = 0; i < length; ++i) p->bytes[i] = data[i];
    if (++txCount == 1) USB_StartPacket();
    __set_PRIMASK(mask);
    return 1;
}

static void USB_InComplete(void)
{
    if (!txCount) return;
#if USB_CDC
    /* Finish a full bulk transfer before advancing to the next queued packet. */
    if (!sendingZlp && txQueue[txHead].length == USB_PacketLimit()) {
        sendingZlp = 1;
        USB_SendEndpoint(USB_LastReport, 0);
        return;
    }
    sendingZlp = 0;
#endif
    txHead = (txHead + 1) % USB_QUEUE_DEPTH;
    if (--txCount) USB_StartPacket();
    else PrevXferComplete = 1;
}

#if USB_OUT_SIZE
int USB_ReadPacket(uint8_t *data, uint16_t capacity)
{
    uint32_t mask = __get_PRIMASK();
    int length = 0;
    unsigned i;
    __disable_irq();
    if (data && rxCount) {
        RxPacket *p = &rxQueue[rxHead];
        if (capacity >= p->length) {
            length = p->length;
            for (i = 0; i < p->length; ++i) data[i] = p->bytes[i];
            rxHead = (rxHead + 1) % USB_QUEUE_DEPTH;
            --rxCount;
        }
    }
    __set_PRIMASK(mask);
    return length;
}

static void USB_OutReceived(uint8_t *data, uint16_t length)
{
    if (!length || length > USB_OUT_SIZE) return;
    if (rxCount < USB_QUEUE_DEPTH) {
        RxPacket *p = &rxQueue[(rxHead + rxCount) % USB_QUEUE_DEPTH];
        unsigned i;
        p->length = length;
        for (i = 0; i < length; ++i) p->bytes[i] = data[i];
        ++rxCount;
    } else ++USB_RxOverruns;
    USB_ReceiveCallback(data, length);
}
#endif
`;
