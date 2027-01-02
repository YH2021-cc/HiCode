use crate::{arr, txt};
use anyhow::{Context, Result, ensure};
use serde_json::{Value as V, json};
use std::{collections::HashSet, io::Write, path::Path};
pub fn validate_project(record: &V) -> Result<()> {
    ensure!(
        record["schema"] == "mgcode.project/v2",
        "仅支持 v2 工程，无法打开旧版工程。"
    );
    for (section, fields) in [
        (record, &["name"][..]),
        (&record["device"], &["id", "package", "pack"][..]),
        (&record["sdk"], &["adapter"][..]),
        (&record["toolchain"], &["id"][..]),
    ] {
        for key in fields {
            ensure!(
                !txt(&section[*key]).trim().is_empty(),
                "工程字段缺失或无效 {key}"
            );
        }
    }
    let id = txt(&record["device"]["id"]);
    let pack = txt(&record["device"]["pack"])
        .split('@')
        .next()
        .unwrap_or_default();
    ensure!(
        id.split_once('/').is_some_and(|(group, chip)| group == pack
            && !chip.is_empty()
            && !chip.contains(['/', '\\'])),
        "芯片与器件包不匹配"
    );
    for key in ["clocks", "pins", "peripherals", "middleware", "codegen"] {
        ensure!(
            record.get(key).is_none_or(V::is_object),
            "工程配置格式错误 {key}"
        );
    }
    ensure!(
        record.get("dmaMemory").is_none_or(V::is_array),
        "工程 DMA 配置格式错误"
    );
    Ok(())
}
fn new_project(p: &V) -> Result<V> {
    let id = txt(&p["id"]);
    let name = id
        .split_once('/')
        .context("缺少芯片型号")?
        .1
        .to_ascii_lowercase();
    let record = json!({
        "schema":"mgcode.project/v2","name":name,
        "device":{"id":id,"package":p["package"],"pack":format!("{}@{}",txt(&p["packId"]),txt(&p["version"]))},
        "sdk":{"adapter":p["adapter"].as_str().unwrap_or("st-spl-f4"),"path":p["sdkPath"],"mode":"copy"},
        "toolchain":{"id":"mdk","compiler":"armcc","generateUnderRoot":false,"heapSize":"0x200","stackSize":"0x400"},
        "clocks":{"sources":{"HSE":{"enabled":true,"freq":8000000}},"targets":{"SYSCLK":p["maxHz"]}},
        "pins":{},"peripherals":{},"codegen":{"outputDir":"generated","generateProject":true}
    });
    validate_project(&record)?;
    Ok(record)
}
fn save(path: &Path, record: &V) -> Result<V> {
    ensure!(
        record["schema"] == "mgcode.project/v2" && path.extension().is_some_and(|s| s == "mgproj"),
        "仅可保存 v2 工程"
    );
    validate_project(record)?;
    let dir = path.parent().context("无效工程目录")?;
    std::fs::create_dir_all(dir)?;
    let mut tmp = tempfile::Builder::new()
        .prefix(".hicode-save-")
        .tempfile_in(dir)?;
    let mut bytes = serde_json::to_vec_pretty(record)?;
    bytes.push(b'\n');
    tmp.write_all(&bytes)?;
    tmp.as_file().sync_all()?;
    // Indexers may temporarily open the destination without FILE_SHARE_DELETE.
    // Retry the same synced file. Never unlink the existing project as a fallback.
    let mut delays = [15, 30, 60, 120, 240, 400].into_iter();
    loop {
        match tmp.persist(path) {
            Ok(_) => break,
            Err(e) => {
                if matches!(e.error.raw_os_error(), Some(5 | 32 | 33))
                    && !path.metadata().is_ok_and(|m| m.permissions().readonly())
                    && let Some(ms) = delays.next()
                {
                    tmp = e.file;
                    std::thread::sleep(std::time::Duration::from_millis(ms));
                    continue;
                }
                return Err(e.error).context("保存工程失败，原文件未替换");
            }
        }
    }
    Ok(V::Null)
}
fn pins(p: &V) -> V {
    let mut used: HashSet<&str> = arr(&p["used"]).iter().map(txt).collect();
    let mut vars = Vec::new();
    for req in arr(&p["requirements"]) {
        let domain: Vec<_> = arr(&req["candidates"])
            .iter()
            .map(txt)
            .filter(|name| !used.contains(name))
            .collect();
        if domain.is_empty() {
            return json!({"conflict":{"requirement":req,"reason":format!("信号 {} 没有可用引脚（候选引脚均已被占用或禁用）",txt(&req["signal"]))}});
        }
        vars.push((req, domain));
    }
    vars.sort_by_key(|(_, domain)| domain.len());
    fn assign<'a>(
        vars: &[(&V, Vec<&'a str>)],
        used: &mut HashSet<&'a str>,
        out: &mut Vec<V>,
    ) -> bool {
        let Some(((req, domain), tail)) = vars.split_first() else {
            return true;
        };
        for pin in domain {
            if !used.insert(pin) {
                continue;
            }
            out.push(json!([req["signal"], pin]));
            if assign(tail, used, out) {
                return true;
            }
            used.remove(pin);
            out.pop();
        }
        false
    }
    let mut out = vec![];
    if assign(&vars, &mut used, &mut out) {
        json!({"assignment":out})
    } else {
        json!({"conflict":{"requirement":vars[0].0,"reason":"在当前锁定条件下无可行分配，请解除某个引脚锁定"}})
    }
}
fn spl(v: &V) -> Result<V> {
    let owner = if let Some(file) = v.get("tickProject") {
        crate::resource_owner::tick(file)?
    } else {
        None
    };
    let mut out = crate::generation::generate(v)?;
    if let Some(irq) = owner {
        out["tick"]["irq"] = json!(irq);
    }
    if v["settings"].is_object() {
        out["crc"] = crc(v)?
    }
    let f0 = v["family"] == "STM32F0";
    let i = &v["iwdg"];
    if i.is_object() {
        let pre = i["prescaler"].as_u64().context("IWDG prescaler")?;
        let reload = i["reload"].as_u64().context("IWDG reload")?;
        let window = i["window"].as_u64().context("IWDG window")?;
        ensure!(
            matches!(pre, 4 | 8 | 16 | 32 | 64 | 128 | 256) && reload <= 4095 && window <= 4095,
            "IWDG 参数越界"
        );
        let windowed = f0 && window < 4095;
        let mut body=if windowed{"    IWDG_Enable();\n"}else{"    RCC_LSICmd(ENABLE);\n    while (RCC_GetFlagStatus(RCC_FLAG_LSIRDY) == RESET) {\n    }\n"}.to_owned();
        body += &format!(
            "    IWDG_WriteAccessCmd(IWDG_WriteAccess_Enable);\n    IWDG_SetPrescaler(IWDG_Prescaler_{pre});\n    IWDG_SetReload({reload}U);\n    while (IWDG_GetFlagStatus(IWDG_FLAG_PVU) != RESET ||\n           IWDG_GetFlagStatus(IWDG_FLAG_RVU) != RESET) {{\n    }}\n"
        );
        if windowed {
            body += &format!(
                "    /* Writing WINR reloads the counter. Do not refresh again here. */\n    IWDG_SetWindowValue({window}U);"
            );
        } else {
            body += "    IWDG_ReloadCounter();\n    IWDG_Enable();"
        }
        out["iwdg"] = V::String(body);
    }
    let w = &v["wwdg"];
    if w.is_object() {
        let pre = w["prescaler"].as_u64().context("WWDG prescaler")?;
        let count = w["counter"].as_u64().context("WWDG counter")?;
        let window = w["window"].as_u64().context("WWDG window")?;
        ensure!(
            matches!(pre, 1 | 2 | 4 | 8)
                && (64..=127).contains(&count)
                && (64..=127).contains(&window),
            "WWDG 参数越界"
        );
        let mut body = format!(
            "    RCC_APB1PeriphClockCmd(RCC_APB1Periph_WWDG, ENABLE);\n    WWDG_SetPrescaler(WWDG_Prescaler_{pre});\n    WWDG_SetWindowValue({window}U);\n"
        );
        if !f0 {
            body.push('\n');
        }
        if w["ewi"] == true {
            body += "    WWDG_ClearFlag();\n    WWDG_EnableIT();\n";
            if !f0 {
                body.push('\n');
            }
        }
        body += &format!("    WWDG_Enable({count}U);");
        out["wwdg"] = V::String(body);
    }
    Ok(out)
}
fn crc(v: &V) -> Result<V> {
    let family = txt(&v["family"]);
    let (chip, bus) = match family {
        "STM32F0" => ("stm32f0xx", "AHB"),
        "STM32F1" => ("stm32f10x", "AHB"),
        "STM32F4" => ("stm32f4xx", "AHB1"),
        _ => anyhow::bail!("未知 CRC 系列"),
    };
    let f0 = family == "STM32F0";
    let mut s = if f0 {
        String::new()
    } else {
        "/* HiCode generated file: Core/Src/stl_crc.c */\n".to_string()
    };
    s += &format!("#include \"{chip}.h\"\n");
    if f0 {
        s += "#include \"stm32f0xx_crc.h\"\n"
    }
    s += "#include \"stl_crc.h\"\n";
    if !f0 {
        s += "\n"
    }
    let pad = if f0 { "" } else { "\n" };
    s += &format!(
        "void STL_CRC_Init(void)\n{{\n{pad}    RCC_{bus}PeriphClockCmd(RCC_{bus}Periph_CRC, ENABLE);\n{pad}"
    );
    if f0 {
        let p = &v["settings"];
        let width = p["width"].as_u64().context("缺少 CRC 宽度")?;
        ensure!(matches!(width, 7 | 8 | 16 | 32), "CRC 宽度无效");
        let mask = (1u64 << width) - 1;
        if p["programmable"] == true {
            let polynomial = p["polynomial"].as_u64().context("缺少 CRC 多项式")?;
            ensure!(polynomial > 0 && polynomial <= mask, "CRC 多项式越界");
            s += &format!(
                "    CRC_PolynomialSizeSelect(CRC_PolSize_{width});\n    CRC_SetPolynomial({polynomial}U);\n"
            );
        }
        let initial = p["initial"].as_u64().context("缺少 CRC 初值")?;
        let rev = txt(&p["reverseIn"]);
        ensure!(
            initial <= mask && matches!(rev, "No" | "8bits" | "16bits" | "32bits"),
            "CRC 参数无效"
        );
        let reverse = if p["reverseOut"] == "on" {
            "ENABLE"
        } else {
            "DISABLE"
        };
        s += &format!(
            "    CRC_SetInitRegister({initial}U);\n    CRC_ReverseInputDataSelect(CRC_ReverseInputData_{rev});\n    CRC_ReverseOutputDataCmd({reverse});\n"
        );
    }
    s += "    CRC_ResetDR();\n}\n";
    Ok(V::String(s))
}
pub fn release(p: &V) -> Result<V> {
    use semver::Version;
    let current = Version::parse(txt(&p["current"]))?;
    let mut best: Option<(Version, V)> = None;
    for r in p["releases"].as_array().context("版本信息无效")? {
        let tag = txt(&r["tag_name"]);
        let Some(raw) = tag.strip_prefix("gpui-v") else {
            continue;
        };
        let Ok(ver) = Version::parse(raw) else {
            continue;
        };
        if r["draft"] == true
            || !ver.build.is_empty()
            || (current.pre.is_empty() && (r["prerelease"] == true || !ver.pre.is_empty()))
        {
            continue;
        }
        let name = "HiCode-GPUI-win-x64.zip";
        let Some(a) = arr(&r["assets"]).iter().find(|a| a["name"] == name) else {
            continue;
        };
        let url = format!("https://github.com/YH2021-cc/HiCode/releases/download/{tag}/{name}");
        let hash = txt(&a["digest"])
            .strip_prefix("sha256:")
            .unwrap_or_default();
        let size = a["size"].as_u64().unwrap_or_default();
        ensure!(
            a["browser_download_url"] == url
                && hash.len() == 64
                && hash
                    .bytes()
                    .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
                && (1..=300 * 1024 * 1024).contains(&size),
            "GPUI 更新包的来源、大小或 SHA-256 信息无效"
        );
        if best.as_ref().is_none_or(|(old, _)| ver > *old) {
            let notes: String = txt(&r["body"]).chars().take(1200).collect();
            best = Some((
                ver,
                json!({"version":raw,"url":url,"hash":hash,"size":size,"notes":notes}),
            ));
        }
    }
    Ok(best.map(|(_, v)| v).unwrap_or_default())
}
fn resources(p: &V) -> V {
    let mut issues = Vec::new();
    let pins = arr(&p["pins"]);
    let checks = arr(&p["checks"]);
    for check in checks {
        let id = txt(&check["id"]);
        let required = arr(&check["required"]);
        let missing: Vec<_> = required
            .iter()
            .filter(|signal| !pins.iter().any(|pin| pin["signal"] == **signal))
            .map(txt)
            .collect();
        if !missing.is_empty() {
            issues.push(json!([
                "PERIPHERAL_PINS_MISSING",
                format!("{id} 缺少必要引脚 {}", missing.join("、")),
                id
            ]));
        }
        if let Some(groups) = check["groups"].as_array() {
            let valid = groups.iter().any(|group| {
                pins.iter()
                    .filter(|pin| required.contains(&pin["signal"]))
                    .all(|pin| arr(group).contains(&pin["name"]))
            });
            if !valid {
                issues.push(json!([
                    "CAN_REMAP",
                    format!("{id} 收发引脚必须使用同一组 AFIO 重映射"),
                    id
                ]))
            }
        }
    }
    let active = |name: &str| checks.iter().any(|check| check["id"] == name);
    if txt(&p["device"]).contains("STM32F103") && active("USB") && (active("CAN") || active("CAN1"))
    {
        issues.push(json!([
            "USB_CAN_CONFLICT",
            "USB 与 CAN 共用专用 SRAM，无法同时使用。",
            "USB"
        ]));
    }
    V::Array(issues)
}
pub fn request(msg: &V) -> Result<V> {
    let p = &msg["args"];
    match txt(&msg["native"]) {
        "new-project" => new_project(p),
        "save" => save(Path::new(txt(&p["path"])), &p["record"]),
        "resources" => Ok(resources(p)),
        "pins" => Ok(pins(p)),
        "spl" => spl(p),
        "patch-project" => crate::project_edit::patch(p),
        "timer-pins" => crate::timer_pins::apply(p),
        "activate" => {
            let file = crate::peripheral_edit::apply(p)?;
            crate::resource_owner::usb(&file)?;
            crate::resource_owner::tick(&file)?;
            Ok(file)
        }
        "tick-owner" => Ok(json!(crate::resource_owner::tick(p)?)),
        "guard-pins" => {
            crate::activation::guard::check(p)?;
            Ok(V::Null)
        }
        "analog-pins" => crate::linkage::analog(p),
        "sync-irqs" => crate::vector_model::sync(p),
        "apply-nvic" => crate::linkage::nvic(p),
        "peripheral" => crate::linkage::peripheral(p),
        "plan-dma" => crate::dma_plan::plan(p),
        "edit-pins" => crate::linkage::pins(p),
        "edit-clock" => crate::peripheral_edit::edit_clock(p),
        "clock-profile" => crate::linkage::profile(p),
        "nvic" => {
            if p["edit"].is_object() {
                crate::vector_model::change(p)
            } else {
                crate::vector_model::rows(p)
            }
        }
        "dma-vectors" => crate::catalog::dma_vectors(p),
        "middleware" => crate::middleware::request(p),
        "f0-templates" => crate::spl_templates::f0(p),
        "templates" => crate::spl_templates::render(p),
        "pll" => crate::pll::solve(p),
        "clock" => crate::clock_solver::solve(p),
        "branches" => crate::clock_solver::branches(p),
        _ => anyhow::bail!("未知 Rust 服务请求"),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_resources() {
        let p = json!({"device":"STM32F103C8Tx","checks":[
            {"id":"CAN","required":["CAN_RX","CAN_TX"],"groups":[["PA11","PA12"],["PB8","PB9"]]},
            {"id":"USB","required":["USB_DM","USB_DP"]}],
            "pins":[{"name":"PB8","signal":"CAN_RX"},{"name":"PA12","signal":"CAN_TX"}]});
        let issues = resources(&p);
        assert_eq!(issues[0][0], "CAN_REMAP");
        assert_eq!(issues[1][0], "PERIPHERAL_PINS_MISSING");
        assert_eq!(issues[2][0], "USB_CAN_CONFLICT");
    }
    #[test]
    fn release_policy() -> Result<()> {
        let asset = json!({"name":"HiCode-GPUI-win-x64.zip","digest":format!("sha256:{}","a".repeat(64)),"size":800,"browser_download_url":"https://github.com/YH2021-cc/HiCode/releases/download/gpui-v2.1.0/HiCode-GPUI-win-x64.zip"});
        let mut args = json!({"current":"2.0.0","releases":[{"tag_name":"gpui-v2.1.0","assets":[asset]},{"tag_name":"v9.0.0"},{"tag_name":"gpui-v9.0.0","draft":true}]});
        assert_eq!(release(&args)?["version"], "2.1.0");
        args["releases"][0]["prerelease"] = json!(true);
        assert!(release(&args)?.is_null());
        args["current"] = json!("2.0.0-alpha.1");
        assert_eq!(release(&args)?["size"], 800);
        args["releases"][0]["assets"][0]["browser_download_url"] =
            json!("https://example.invalid/update");
        assert!(release(&args).is_err());
        Ok(())
    }
    #[test]
    fn pin_conflict_and_backtracking() {
        let mut p = json!({"used":["PA0","PA1"],"requirements":[{"signal":"TX","candidates":["PA0","PA1","PA2","PA3"]},{"signal":"RX","candidates":["PA2","PA4"]},{"signal":"CK","candidates":["PA2","PA4"]}]});
        assert_eq!(
            pins(&p)["assignment"],
            json!([["TX", "PA3"], ["RX", "PA2"], ["CK", "PA4"]])
        );
        p["used"] = json!(["PA0", "PA1", "PA3"]);
        assert!(pins(&p)["conflict"].is_object());
    }
    #[test]
    fn project_replace() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("工程.mgproj");
        let mut record = new_project(
            &json!({"id":"st.stm32f1/STM32F103C8Tx","packId":"st.stm32f1","package":"LQFP48","version":"1","adapter":"st-spl-f1","maxHz":72000000}),
        )?;
        let mut invalid = record.clone();
        invalid["device"]["pack"] = json!("st.stm32f4@1");
        assert!(validate_project(&invalid).is_err());
        save(&path, &record)?;
        use std::os::windows::fs::OpenOptionsExt;
        let locked = || {
            std::fs::File::options()
                .read(true)
                .share_mode(1)
                .open(&path)
        };
        let handle = locked()?;
        let before = std::fs::read(&path)?;
        record["name"] = json!("b");
        assert!(save(&path, &record).is_err());
        assert_eq!(before, std::fs::read(&path)?);
        drop(handle);
        let handle = locked()?;
        let release = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(90));
            drop(handle);
        });
        save(&path, &record)?;
        release.join().unwrap();
        assert!(save(&path, &V::Null).is_err());
        assert_eq!(serde_json::from_slice::<V>(&std::fs::read(path)?)?, record);
        assert_eq!(dir.path().read_dir()?.count(), 1);
        Ok(())
    }
    #[test]
    fn usb_pll_limits() {
        let mut args = json!({"family":"STM32F4","id":"STM32F429ZITx","ext":8000000,"source":"HSE","max":180000000,"hz":180000000,"usb":true});
        assert!(crate::pll::solve(&args).is_err());
        args["hz"] = json!(168000000);
        let plan = crate::pll::solve(&args).unwrap();
        assert_eq!(plan["q"].as_f64(), Some(7.));
        let f1 = json!({"family":"STM32F1","id":"STM32F107VCTx","ext":25000000,"source":"HSE","max":72000000,"hz":72000000,"usb":true});
        assert_eq!(crate::pll::solve(&f1).unwrap()["prediv1Source"], "PLL2");
        let f0 = json!({"family":"STM32F0","id":"STM32F030C8Tx","ext":8000000,"source":"HSI","max":48000000,"hz":48000000,"usb":true});
        assert_eq!(crate::pll::solve(&f0).unwrap()["xtpre"], 2);
    }
}
