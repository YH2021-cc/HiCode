//! Render the bundled SPL templates from the normalized project model.
//! A model can select a family but cannot supply a path or template source.
use crate::{engine, txt};
use anyhow::{Context, Result, bail};
use minijinja::{Environment, UndefinedBehavior};
use serde_json::{Value as V, json};
use std::{fs, sync::OnceLock};
static F0: OnceLock<Environment<'static>> = OnceLock::new();
static F1: OnceLock<Environment<'static>> = OnceLock::new();
static F4: OnceLock<Environment<'static>> = OnceLock::new();

fn environment(family: &str) -> Result<&'static Environment<'static>> {
    let (cache, pack) = match family {
        "STM32F0" => (&F0, "st.stm32f0"),
        "STM32F1" => (&F1, "st.stm32f1"),
        "STM32F4" => (&F4, "st.stm32f4"),
        _ => bail!("未知 SPL 系列 {family}"),
    };
    if let Some(env) = cache.get() {
        return Ok(env);
    }
    let mut env = Environment::new();
    env.add_filter("bounded", |value: String, low: i64, high: i64| {
        value.parse::<i64>().unwrap_or(low).clamp(low, high)
    });
    env.set_keep_trailing_newline(true);
    env.set_undefined_behavior(UndefinedBehavior::Chainable);
    let root = engine::root().join("packs").join(pack).join("templates");
    for group in ["common", "spl", "project"] {
        if family == "STM32F0" && group != "spl" {
            continue;
        }
        for file in fs::read_dir(root.join(group))? {
            let file = file?;
            let name = file
                .file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("模板文件名无效"))?;
            if !name.ends_with(".njk") || !file.file_type()?.is_file() {
                continue;
            }
            let path = format!("{group}/{name}");
            let src = fs::read_to_string(file.path())?
                .replace("\r\n", "\n")
                .replace(".length", "|length");
            env.add_template_owned(path.clone(), src)
                .with_context(|| path)?;
        }
    }
    Ok(cache.get_or_init(|| env))
}
pub fn f0(request: &V) -> Result<V> {
    let env = environment("STM32F0")?;
    let mut result = json!({});
    for job in crate::arr(&request["jobs"]) {
        let kind = txt(&job["kind"]);
        let instance = txt(&job["instance"]);
        anyhow::ensure!(
            matches!(
                kind,
                "uart" | "can" | "spi" | "i2s" | "i2c" | "adc" | "dac" | "tim"
            ) && !instance.is_empty()
                && instance.bytes().all(|b| b.is_ascii_alphanumeric()),
            "F0 模板参数无效"
        );
        let name = format!("spl/stl_{kind}.c.njk");
        result[instance] = json!(env.get_template(&name)?.render(job).with_context(|| name)?);
    }
    Ok(result)
}
pub fn render(model: &V) -> Result<V> {
    let family = txt(&model["family"]);
    let env = environment(family)?;
    let driver = if family == "STM32F1" {
        "stm32f10x"
    } else {
        "stm32f4xx"
    };
    let mut paths = vec![
        "common/main.c.njk".into(),
        "common/stl_config.h.njk".into(),
        format!("project/{driver}_conf.h.njk"),
        format!("spl/{driver}_it.c.njk"),
    ];
    if model["toolchain"] == "cmake-gcc" {
        for file in ["arm-none-eabi.cmake", "linker.ld", "CMakeLists.txt"] {
            paths.push(format!("project/{file}.njk"))
        }
    }
    for (key, stem) in [
        ("", "system_config"),
        ("gpio", "gpio"),
        ("exti", "exti"),
        ("uarts", "uart"),
        ("timers", "tim"),
        ("adcs", "adc"),
        ("dacs", "dac"),
        ("spis", "spi"),
        ("i2cs", "i2c"),
        ("cans", "can"),
        ("sdios", "sdio"),
        ("rtc", "rtc"),
        ("fsmcs", "fsmc"),
        ("wdg", "wdg"),
        ("crc", "crc"),
    ] {
        if !key.is_empty()
            && match &model[key] {
                V::Null | V::Bool(false) => true,
                V::Array(a) => a.is_empty(),
                _ => false,
            }
        {
            continue;
        }
        for ext in ["c", "h"] {
            if key == "crc" && ext == "c" && model["nativeSpl"]["crc"].is_string() {
                continue;
            }
            paths.push(format!("spl/stl_{stem}.{ext}.njk"));
        }
    }
    let ctx = minijinja::Value::from_serialize(model);
    let mut result = json!({});
    for path in paths {
        let code = env
            .get_template(&path)?
            .render(&ctx)
            .with_context(|| path.clone())?;
        result[path] = json!(code);
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundled_templates() -> Result<()> {
        for family in ["STM32F0", "STM32F1", "STM32F4"] {
            environment(family)?;
        }
        Ok(())
    }
}
