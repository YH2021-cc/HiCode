"""Rebuild device routing tables from a local CubeMX db/mcu directory."""
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from functools import cache

root = Path(sys.argv[1])
refs = {}
for f in root.glob("STM32F[014]*.xml"):
    match = re.search(r"\((.*?)\)", f.stem)
    if match:
        for v in match[1].split("-"):
            refs[f.stem.replace(match[0], v)] = f
    else:
        refs[f.stem] = f


@cache
def modes(ip, version):
    return ET.parse(root / "IP" / f"{ip}-{version}_Modes.xml")


def supported(expr, chip, ips):
    if not expr:
        return True
    if expr.startswith("static:"):
        expr = expr[7:].split(";")[0]
    if expr.startswith("!"):
        return not supported(expr[1:], chip, ips)
    expr = expr.strip("()")
    for op, combine in (("|", any), ("&", all)):
        if op in expr:
            return combine(supported(x, chip, ips) for x in expr.split(op))
    if expr.endswith("_Exist"):
        return expr[:-6] in ips
    if expr.startswith("STM32"):
        return re.fullmatch(expr.split("_")[0].replace("x", ".") + ".*", chip) is not None
    return expr != "MISC_REMAP_SEMAPHORE"


def profile(chip):
    ips = {x.get("InstanceName"): x.get("Version") for x in ET.parse(refs[chip]).findall("{*}IP")}
    if "DAC" in ips:
        ips["DAC1"] = ips["DAC"]
    f1 = chip.startswith("STM32F1")
    dual = not f1 or chip.startswith(("STM32F105", "STM32F107")) or chip[10] in "CDEFG"
    vectors, slots = {}, {}
    for x in modes("NVIC", ips["NVIC"]).findall('.//{*}RefParameter[@Name="IRQn"]/{*}PossibleValue'):
        if (x.get("Condition") == "MISC_REMAP_SEMAPHORE" or x.get("Diagnostic") == "static" or x.get("Condition","").startswith("static:")) and not supported(x.get("Condition"), chip, ips):
            continue
        irq, flags, names, controllers, ranges, *_ = (x.get("Value") + "::::").split(":")
        if f1:
            irq = {"RTC_Alarm_IRQn": "RTCAlarm_IRQn", "USB_LP_IRQn": "USB_LP_CAN1_RX0_IRQn",
                   "USB_HP_IRQn": "USB_HP_CAN1_TX_IRQn"}.get(irq, irq)
        owners = names.split(",") if names else []
        if irq.startswith("DMA2_") and not dual:
            continue
        if names == "DMA" and re.match(r"DMA\d+_", irq):
            for unit, interval in zip(controllers.split(","), ranges.split(";")):
                ends = list(map(int, interval.split(",")))
                for i in range(ends[0], ends[-1]+1):
                    slots[unit + (" Stream" if chip.startswith("STM32F4") else " Channel") + str(i)] = irq
        elif owners and not any(k in ips or k.startswith(("EXTI","GPIO","SYS","PVD","TAMP")) for k in owners):
            continue
        vectors[irq] = [x.get("Comment"), owners]
    dma = modes("DMA", ips["DMA"])
    channels = {}
    for ref in dma.findall('.//{*}RefMode'):
        ch = ref.find('{*}Parameter[@Name="Channel"]/{*}PossibleValue')
        if ch is not None and ch.text:
            channels[ref.get("Name").split(":")[0]] = int(ch.text.split("_")[-1])
    routes = {}
    for slot in dma.findall(".//{*}Mode"):
        key = slot.get("Name").replace("_", " ", 1)
        if key not in slots:
            continue
        for req in slot.findall(".//{*}Mode"):
            raw = req.get("Name")
            name = raw.split(":")[0]
            channel = re.search(r":DMA_CHANNEL_(\d+)", raw)
            index = int(channel[1]) if channel else channels.get(name, int(key[-1]) if " Channel" in key else 0)
            source = name.split("_")[0]
            if source not in ips and source not in ("DAC1","DAC2","MEMTOMEM") and name not in ips:
                continue
            if source in ("DAC1","DAC2") and "DAC1" not in ips:
                continue
            if f1 and name == "SDIO":
                for direction in ("RX", "TX"):
                    routes.setdefault("SDIO_"+direction, {})[key] = index
                continue
            if f1 and name in ("DAC_CH1", "DAC_CH2"):
                name = "DAC" + name[-1]
            routes.setdefault(name, {})[key] = index
    return dict(vectors=vectors, slots=slots, routes=routes)


devices, profiles = {}, []
for path in sorted(Path("packs").glob("st.stm32f[014]/devices/*.json")):
    name = path.stem
    data = profile(name if name in refs else name[:-1]+"x")
    assert data["slots"] and data["routes"], name
    if data not in profiles:
        profiles.append(data)
    devices[name] = profiles.index(data)
print(len(devices), "devices,", len(profiles), "profiles")
Path("src/core/cube-routes.json").write_text(json.dumps(dict(devices=devices, profiles=profiles), separators=(",", ":")).replace('},"slots"', '},\n"slots"').replace('},"routes"', '},\n"routes"').replace('}},{"vectors"', '}},\n{"vectors"')+"\n", encoding="utf8")
