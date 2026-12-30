use super::*;

pub(super) fn sections(family: &str) -> Vec<(usize, &'static str)> {
    let mut tabs = vec![(0, "Clock and Time Base")];
    if family == "STM32F1" {
        tabs.push((5, "Alarm"))
    } else {
        tabs.extend([(8, "Time and Date"), (5, "Alarm A")]);
        if family == "STM32F4" {
            tabs.push((9, "Alarm B"))
        }
        tabs.push((6, "Wakeup and Timestamp"));
    }
    tabs.extend([(7, "Output and Calibration"), (1, "Interrupts / NVIC")]);
    tabs
}

pub(super) fn badge(p: &V, pane: usize) -> String {
    let field = |key: &str| {
        p["rtc"]
            .as_object()?
            .values()
            .flat_map(arr)
            .flat_map(|g| arr(&g["fields"]))
            .find(|f| f["key"] == key)
            .map(|f| &f["value"])
    };
    match pane {
        0 => field("clockSource")
            .map(|v| {
                txt(v)
                    .split_whitespace()
                    .next()
                    .unwrap_or_default()
                    .to_owned()
            })
            .unwrap_or_default(),
        8 => format!(
            "{:02}:{:02}",
            field("timeHour").and_then(V::as_u64).unwrap_or(0),
            field("timeMinute").and_then(V::as_u64).unwrap_or(0)
        ),
        5 | 6 | 9 => {
            let key = match pane {
                5 => "alarmAEnable",
                6 => "wakeupEnable",
                _ => "alarmBEnable",
            };
            match field(key) {
                Some(v) if v == "Enabled" => "ON".into(),
                Some(_) => "OFF".into(),
                None => String::new(),
            }
        }
        1 => arr(&p["irqs"])
            .iter()
            .filter(|r| r["enabled"] == true)
            .count()
            .to_string(),
        _ => String::new(),
    }
}

// The engine keeps both alarms together and calendar fields alongside the clock.
// Split only the view so the existing SPL validation and save format stay shared.
fn group_pane(source: usize, group: &V) -> usize {
    let key = txt(&group["fields"][0]["key"]);
    match source {
        0 if matches!(key, "hourFormat" | "dateYear") => 8,
        5 if key == "alarmBEnable" => 9,
        _ => source,
    }
}

impl HiCode {
    pub fn rtc_panel(&self, p: &V, pane: usize, wide: bool, cx: &mut Cx) -> Div {
        let source = match pane {
            8 => 0,
            9 => 5,
            _ => pane,
        };
        let mut list = scroll(format!("rtc-{pane}")).gap_4();
        let mut extra = Vec::new();
        for group in arr(&p["rtc"][source.to_string()])
            .iter()
            .filter(|g| group_pane(source, g) == pane)
        {
            let mut fields = Vec::new();
            for f in arr(&group["fields"]) {
                let mut f = f.clone();
                if pane == 0 {
                    match txt(&f["key"]) {
                        "clockSource" => f["label"] = json!("Clock Source"),
                        "prescaler" => f["label"] = json!("Prescaler (20-bit PRL)"),
                        "asyncPrescaler" | "syncPrescaler" => {}
                        _ if f["bad"] != true => {
                            extra.push(f);
                            continue;
                        }
                        _ => {}
                    }
                }
                fields.push(f);
            }
            if fields.is_empty() {
                continue;
            }
            let title = if pane == 0 {
                "Clock and Time Base"
            } else {
                txt(&group["title"])
            };
            list = list.child(self.field_card(
                title,
                &fields,
                "rtc-change",
                wide && !(pane == 0 && self.state["project"]["family"] == "STM32F1"),
                cx,
            ));
        }
        if matches!(pane, 5 | 9)
            && arr(&p["rtc"][source.to_string()])
                .iter()
                .filter(|group| group_pane(source, group) == pane)
                .flat_map(|group| arr(&group["fields"]))
                .any(|field| {
                    matches!(txt(&field["key"]), "alarmAInterrupt" | "alarmBInterrupt")
                        && field["value"] == "Enabled"
                })
            && let Some(priority) = self.rtc_alarm_priority(cx)
        {
            list = list.child(priority);
        }
        if !extra.is_empty() {
            list = list.child(self.spl_options(&extra, "rtc-change", wide, cx));
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}

#[cfg(test)]
mod tests {
    use super::{badge, group_pane, sections};
    use serde_json::json;
    #[test]
    fn rtc_pages_and_live_badges_follow_the_model() {
        let groups = json!({"rtc":{"0":[{"fields":[{"key":"hourFormat"},{"key":"timeHour","value":7},{"key":"timeMinute","value":4}]}],"5":[{"fields":[{"key":"alarmAEnable","value":"Disabled"}]},{"fields":[{"key":"alarmBEnable","value":"Enabled"}]}]}});
        assert_eq!(group_pane(0, &groups["rtc"]["0"][0]), 8);
        assert_eq!(group_pane(5, &groups["rtc"]["5"][1]), 9);
        assert_eq!(badge(&groups, 8), "07:04");
        assert_eq!(badge(&groups, 5), "OFF");
        assert_eq!(badge(&groups, 9), "ON");
        for (family, ids) in [
            ("STM32F1", vec![0, 5, 7, 1]),
            ("STM32F0", vec![0, 8, 5, 6, 7, 1]),
            ("STM32F4", vec![0, 8, 5, 9, 6, 7, 1]),
        ] {
            assert_eq!(
                sections(family).iter().map(|x| x.0).collect::<Vec<_>>(),
                ids
            );
        }
    }
}
