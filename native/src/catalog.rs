use super::*;
use anyhow::{Context as _, Result, ensure};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    sync::OnceLock,
};
#[derive(Deserialize)]
struct Device {
    id: String,
    #[serde(rename = "displayName")]
    name: Option<String>,
    family: String,
    core: Core,
    memory: Memory,
    packages: Vec<Package>,
}
#[derive(Deserialize)]
struct Core {
    arch: String,
}
#[derive(Deserialize)]
struct Memory {
    flash: u64,
    ram: u64,
}
#[derive(Deserialize)]
struct Package {
    name: String,
}

pub fn load() -> Result<V> {
    let mut devices = vec![];
    let mut ids = BTreeSet::new();
    for family in ["f0", "f1", "f4"] {
        let pack = format!("st.stm32{family}");
        let dir = engine::root().join("packs").join(&pack).join("devices");
        for entry in fs::read_dir(&dir).with_context(|| dir.display().to_string())? {
            let file = entry?.path();
            if !file.extension().is_some_and(|e| e == "json") {
                continue;
            }
            let d: Device = serde_json::from_slice(&fs::read(&file)?)
                .with_context(|| file.display().to_string())?;
            ensure!(
                d.id == format!("{pack}/{}", file.file_stem().unwrap().to_string_lossy())
                    && ids.insert(d.id.clone())
                    && !d.packages.is_empty(),
                "芯片包异常 {}",
                d.id
            );
            devices.push(json!({"packId":pack,"id":d.id,"name":d.name.as_deref().unwrap_or_else(||d.id.rsplit('/').next().unwrap_or(&d.id)),"family":d.family,"core":d.core.arch,
 "flashKB":(d.memory.flash+512)/1024,"ramKB":(d.memory.ram+512)/1024,"packages":d.packages.into_iter().map(|p|p.name).collect::<Vec<_>>()}))
        }
    }
    devices.sort_by(|a, b| txt(&a["name"]).cmp(txt(&b["name"])));
    Ok(json!({"devices":devices}))
}

#[derive(Deserialize)]
struct Db {
    devices: HashMap<String, usize>,
    profiles: Vec<Profile>,
}
#[derive(Deserialize)]
pub(crate) struct Profile {
    pub slots: HashMap<String, String>,
    pub vectors: V,
    pub routes: BTreeMap<String, BTreeMap<String, u32>>,
}
pub(crate) fn profile(id: &str) -> Result<&'static Profile> {
    let chip = id.rsplit('/').next().unwrap_or(id);
    db().devices
        .get(chip)
        .and_then(|index| db().profiles.get(*index))
        .context("缺少设备路由表")
}
fn db() -> &'static Db {
    static DB: OnceLock<Db> = OnceLock::new();
    DB.get_or_init(|| {
        serde_json::from_str(include_str!("../../src/core/cube-routes.json"))
            .expect("built-in DMA profiles")
    })
}
// A DMA IRQ belongs to the physical vector, even when requests change slots.
pub fn dma_vectors(payload: &V) -> Result<V> {
    let chip = txt(&payload["device"])
        .rsplit('/')
        .next()
        .unwrap_or_default();
    let profile = db()
        .devices
        .get(chip)
        .and_then(|i| db().profiles.get(*i))
        .context("缺少 DMA 配置")?;
    let peripherals = &payload["peripherals"];
    let mut result = json!({});
    for request in arr(&payload["requests"]) {
        let instance = txt(&request["instance"]);
        let cfg = &peripherals[instance];
        let prev = arr(&cfg["irqs"]);
        let mut next: Vec<V> = prev
            .iter()
            .filter(|row| {
                !["DMA1_", "DMA2_"]
                    .iter()
                    .any(|prefix| txt(&row["irq"]).starts_with(prefix))
            })
            .cloned()
            .collect();
        let vector = |row: &V| profile.slots.get(txt(&row["stream"]));
        for dma in arr(&request["dma"]) {
            let Some(irq) = vector(dma) else { continue };
            if next.iter().any(|row| row["irq"] == *irq) {
                continue;
            }
            let peer = peripherals
                .as_object()
                .into_iter()
                .flatten()
                .find_map(|(id, other)| {
                    if id == instance
                        || matches!(txt(&other["mode"]), "" | "Disabled")
                        || !arr(&other["dma"])
                            .iter()
                            .any(|row| vector(row) == Some(irq))
                    {
                        return None;
                    }
                    arr(&other["irqs"]).iter().find(|row| row["irq"] == *irq)
                });
            let saved = peer
                .or_else(|| prev.iter().find(|row| row["irq"] == *irq))
                .or_else(|| {
                    let old = arr(&cfg["dma"])
                        .iter()
                        .find(|row| row["request"] == dma["request"])?;
                    let old_irq = vector(old)?;
                    prev.iter().find(|row| row["irq"] == *old_irq)
                })
                .unwrap_or(&V::Null);
            let name = profile
                .vectors
                .get(irq)
                .and_then(|v| v[0].as_str())
                .unwrap_or(irq.as_str());
            next.push(json!({"irq":irq,"name":name,"enabled":saved["enabled"]==true,
                "preempt":saved["preempt"].as_u64().unwrap_or(0),"sub":saved["sub"].as_u64().unwrap_or(0)}));
        }
        result[instance] = V::Array(next);
    }
    Ok(result)
}

pub fn controllers(chip: &str) -> Vec<&'static str> {
    let mut names = Vec::new();
    let id = chip.rsplit('/').next().unwrap_or(chip);
    if let Some(profile) = db().devices.get(id).and_then(|i| db().profiles.get(*i)) {
        for name in ["DMA1", "DMA2"] {
            if profile
                .routes
                .values()
                .any(|slots| slots.keys().any(|s| s.starts_with(name)))
            {
                names.push(name);
            }
        }
        if profile.routes.contains_key("MEMTOMEM") {
            names.push("MemToMem");
        }
    }
    names
}

pub fn routes(chip: &str, instance: &str) -> Vec<V> {
    let id = chip.rsplit('/').next().unwrap_or(chip);
    let Some(profile) = db().devices.get(id).and_then(|i| db().profiles.get(*i)) else {
        return vec![];
    };
    let key = instance.replacen("I2S", "SPI", 1);
    let mut result = vec![];
    for (req, slots) in &profile.routes {
        let owner = if matches!(req.as_str(), "DAC1" | "DAC2") {
            "DAC"
        } else {
            req.split('_').next().unwrap_or("")
        };
        if owner != key
            || req == "SDIO"
            || (instance.starts_with("I2S") && !req.starts_with(&format!("{key}_")))
        {
            continue;
        }
        for (stream, channel) in slots {
            let direction =
                if req.ends_with("_RX") || req.starts_with("ADC") || req.starts_with("DCMI") {
                    "p2m"
                } else {
                    "m2p"
                };
            let width = if req.starts_with("DCMI") || req.starts_with("SDIO_") {
                "word"
            } else if ["ADC", "DAC", "SAI", "TIM"]
                .iter()
                .any(|k| req.starts_with(k))
            {
                "halfword"
            } else {
                "byte"
            };
            let mut row = json!({"periphDataWidth":width,"memDataWidth":width,"request":req,"stream":stream,"channel":channel,"direction":direction,"priority":"low","mode":"normal","memInc":true,"periphInc":false});
            if key == "MEMTOMEM" {
                row["direction"] = json!("m2m");
                row["periphInc"] = json!(true);
                row["useFifo"] = json!(stream.contains("Stream"));
            }
            if key.starts_with("TIM") {
                // One physical slot may serve multiple independent timer events.
                if let Some((_, events)) = req.split_once('_') {
                    for event in events.split('/') {
                        row["request"] = json!(format!("{key}_{event}"));
                        if let Some(direct) = profile
                            .routes
                            .get(&format!("{key}_{event}"))
                            .and_then(|slots| slots.get(stream))
                        {
                            row["channel"] = json!(direct);
                        } else {
                            row["channel"] = json!(channel);
                        }
                        if !result.contains(&row) {
                            result.push(row.clone());
                        }
                    }
                }
            } else {
                result.push(row);
            }
        }
    }
    result
}
pub fn available(state: &V, p: &V, routes: Vec<V>) -> Vec<V> {
    let id = txt(&p["instance"]);
    if p["busDma"]["blocked"] == true {
        return vec![];
    }
    let params = &p["params"];
    let chip = txt(&state["project"]["deviceId"]);
    let occupied = arr(&state["peripherals"])
        .iter()
        .filter(|per| per["active"] == true)
        .flat_map(|per| arr(&per["dma"]))
        .chain(arr(&state["dmaMemory"]))
        .collect::<Vec<_>>();
    let remap = state["objectConfigs"]["DAC"]["params"]["tim67DacDmaRemap"] == true;
    let mut available = Vec::new();
    for row in &routes {
        let req = txt(&row["request"]);
        if occupied
            .iter()
            .any(|d| (req != "MEMTOMEM" && d["request"] == req) || d["stream"] == row["stream"])
        {
            continue;
        }
        if chip.contains("STM32F100")
            && matches!(req, "TIM6_UP" | "TIM7_UP" | "DAC1" | "DAC2")
            && routes
                .iter()
                .any(|d| d["request"] == req && txt(&d["stream"]).starts_with("DMA2"))
            && txt(&row["stream"]).starts_with("DMA1") != remap
        {
            continue;
        }
        let allowed = if id == "SAI1" {
            match txt(&params["block"]) {
                "AB" => matches!(req, "SAI1_A" | "SAI1_B"),
                "B" => req == "SAI1_B",
                _ => req == "SAI1_A",
            }
        } else if id.starts_with("TIM") && req.contains("_CH") {
            let n = req.rsplit_once("_CH").unwrap().1;
            !matches!(
                txt(&params[format!("ch{n}Mode")]),
                "" | "disable" | "disabled"
            )
        } else if let Some(suffix) = p["busDma"]["suffix"].as_str() {
            req.ends_with(suffix)
        } else if id.starts_with("I2S") {
            req.ends_with(if txt(&params["i2sMode"]).contains("-rx-") {
                "_RX"
            } else {
                "_TX"
            })
        } else if matches!(id, "DAC" | "DAC1") {
            if req.ends_with('2') {
                params["out2"] == true
            } else {
                params["out1"] != false
            }
        } else if id.starts_with("USART") || id.starts_with("UART") {
            match txt(&params["dataDirection"]) {
                "tx" => req.ends_with("_TX"),
                "rx" => req.ends_with("_RX"),
                _ => true,
            }
        } else {
            true
        };
        if allowed {
            let mut row = row.clone();
            if id.starts_with("TIM") {
                if let Some((_, n)) = req.rsplit_once("_CH") {
                    if matches!(txt(&params[format!("ch{n}Mode")]), "input" | "pwmi") {
                        row["direction"] = json!("p2m");
                    }
                }
            }
            if id == "SAI1" {
                let rx = if req == "SAI1_B" && params["block"] == "AB" {
                    params["directionB"] != "tx"
                } else {
                    params["direction"] == "rx"
                };
                row["direction"] = json!(if rx { "p2m" } else { "m2p" });
            }
            if let Some(width) = p["busDma"]["width"].as_str() {
                row["periphDataWidth"] = json!(width);
                row["memDataWidth"] = json!(width);
            }
            available.push(row)
        }
    }
    available
}
#[cfg(test)]
mod tests {
    use super::{arr, db, load, routes, txt};
    #[test]
    fn dac_routes_follow_channels() {
        let single = routes("STM32F051K8Tx", "DAC1");
        assert_eq!(single[0]["request"], "DAC1_CH1");
        for chip in ["STM32F072CBTx", "STM32F103ZETx", "STM32F407ZGTx"] {
            let p = super::json!({"instance":"DAC","params":{"out1":false,"out2":true}});
            let rows = super::available(&super::V::Null, &p, routes(chip, "DAC"));
            assert!(!rows.is_empty());
            assert!(rows.iter().all(|d| txt(&d["request"]).ends_with('2')
                && d["direction"] == "m2p"
                && d["periphDataWidth"] == "halfword"));
        }
    }
    #[test]
    fn filter_routes() {
        let chip = "STM32F103C8Tx";
        let mut s = super::json!({"peripherals":[]});
        let p = super::json!({"instance":"USART1","params":{"dataDirection":"rx"}});
        let rx = super::available(&s, &p, routes(chip, "USART1"));
        assert_eq!(rx.len(), 1);
        assert_eq!(rx[0]["request"], "USART1_RX");
        s["peripherals"] =
            super::json!([{"active":true,"dma":[{"request":"OTHER","stream":rx[0]["stream"]}]}]);
        assert!(super::available(&s, &p, routes(chip, "USART1")).is_empty());
        assert_eq!(routes(chip, "ADC1")[0]["memDataWidth"], "halfword");
        let master = super::json!({"instance":"ADC1","busDma":{"width":"word"}});
        let rows = super::available(&super::V::Null, &master, routes("STM32F407ZGTx", "ADC1"));
        assert_eq!(rows[0]["memDataWidth"], "word");
        let slave = super::json!({"instance":"ADC2","busDma":{"blocked":true}});
        assert!(
            super::available(&super::V::Null, &slave, routes("STM32F407ZGTx", "ADC2")).is_empty()
        );
        let bus = super::json!({"instance":"SPI1","busDma":{"width":"halfword","suffix":"_RX"}});
        let rows = super::available(&super::V::Null, &bus, routes(chip, "SPI1"));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["request"], "SPI1_RX");
        assert_eq!(rows[0]["memDataWidth"], "halfword");
        let t = super::json!({"instance":"TIM3","params":{"ch1Mode":"pwm"}});
        let channels = super::available(&super::V::Null, &t, routes(chip, "TIM3"));
        let ch = channels
            .iter()
            .find(|d| d["request"] == "TIM3_CH1")
            .unwrap();
        assert_eq!(ch["direction"], "m2p");
        assert_eq!(ch["periphDataWidth"], "halfword");
        assert!(
            channels
                .iter()
                .any(|d| d["request"] == "TIM3_TRIG" && d["stream"] == ch["stream"])
        );
        assert!(channels.iter().all(|d| !txt(&d["request"]).contains('/')));
        let capture = super::json!({"instance":"TIM3","params":{"ch1Mode":"input"}});
        let rows = super::available(&super::V::Null, &capture, routes(chip, "TIM3"));
        assert!(
            rows.iter()
                .any(|d| d["request"] == "TIM3_CH1" && d["direction"] == "p2m")
        );
        assert!(!channels.iter().any(|d| d["request"] == "TIM3_CH3"));
    }
    #[test]
    fn all_families_and_routes() {
        let catalog = load().unwrap();
        let devices = arr(&catalog["devices"]);
        assert_eq!(devices.len(), 340);
        for (f, n) in [("STM32F0", 111), ("STM32F1", 125), ("STM32F4", 104)] {
            assert_eq!(devices.iter().filter(|d| d["family"] == f).count(), n)
        }
        for d in devices {
            let id = txt(&d["id"]);
            let tabs = super::controllers(id);
            assert!(tabs.contains(&"DMA1") && tabs.contains(&"MemToMem"));
            let mem = routes(id, "MEMTOMEM");
            let first = &mem[0];
            assert_eq!(first["direction"], "m2m");
            assert_eq!(first["periphInc"], true);
            if id.contains("STM32F4") {
                assert!(
                    mem.iter()
                        .all(|m| txt(&m["stream"]).starts_with("DMA2 Stream")
                            && m["useFifo"] == true)
                );
            }
            let state = super::json!({"dmaMemory":[first]});
            let owner = super::json!({"instance":"MEMTOMEM"});
            let free = super::available(&state, &owner, mem.clone());
            assert_eq!(free.len() + 1, mem.len());
            assert!(!free.iter().any(|m| m["stream"] == first["stream"]));
            assert!(
                db().devices.contains_key(id.rsplit('/').next().unwrap()),
                "{id}"
            );
        }
        assert!(
            routes("STM32F103C8Tx", "USART1")
                .iter()
                .any(|v| v["request"] == "USART1_RX" && v["direction"] == "p2m")
        );
        assert!(routes("STM32F103C8Tx", "CAN").is_empty())
    }
}
