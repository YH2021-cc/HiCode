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
struct Profile {
    routes: BTreeMap<String, BTreeMap<String, u32>>,
}
fn db() -> &'static Db {
    static DB: OnceLock<Db> = OnceLock::new();
    DB.get_or_init(|| {
        serde_json::from_str(include_str!("../../src/core/cube-routes.json"))
            .expect("built-in DMA profiles")
    })
}
pub fn routes(chip: &str, instance: &str) -> Vec<V> {
    let id = chip.rsplit('/').next().unwrap_or(chip);
    let Some(profile) = db().devices.get(id).and_then(|i| db().profiles.get(*i)) else {
        return vec![];
    };
    let key = instance.replacen("I2S", "SPI", 1);
    let mut result = vec![];
    for (req, slots) in &profile.routes {
        let owner = if req.starts_with("DAC") {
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
            result.push(json!({"request":req,"stream":stream,"channel":channel,"direction":direction,"priority":"low","mode":"normal","memInc":true,"periphInc":false}))
        }
    }
    result
}
#[cfg(test)]
mod tests {
    use super::{arr, db, load, routes, txt};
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
