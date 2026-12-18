// uVision generates the scatter file from the target regions, not the CPU description.
export function withMdkMemory(xml: string, ram: string, flash: string): string {
  return xml.replace(/<(IRAM|IROM|OCR_RVCT4|OCR_RVCT9)>[\s\S]*?<\/\1>/g, (region, tag) => {
    const size = tag === 'IRAM' || tag === 'OCR_RVCT9' ? ram : flash;
    return region.replace(/<Size>[^<]*<\/Size>/, '<Size>' + size + '</Size>');
  });
}
