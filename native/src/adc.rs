use super::*;

const OP: &str = "adc-change";

impl HiCode {
    pub fn adc_parameters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
        let mut list = scroll(format!("adc-{}", self.id)).gap_4();
        // Ranks separate the regular and injected cards in the original editor.
        for groups in [
            &[
                ("common", "ADC_Common_Settings"),
                ("basic", "ADC_Settings"),
                ("regular", "ADC_Regular_ConversionMode"),
            ][..],
            &[
                ("injected", "ADC_Injected_ConversionMode"),
                ("watch", "WatchDog"),
            ][..],
        ] {
            let visible: Vec<_> = groups
                .iter()
                .copied()
                .filter(|(key, _)| !arr(&m[*key]).is_empty())
                .collect();
            for chunk in visible.chunks(if wide { 2 } else { 1 }) {
                let mut line = div().flex().gap_4().min_w_0().flex_shrink_0();
                for &(key, title) in chunk {
                    line = line.child(
                        self.field_card(title, arr(&m[key]), OP, wide && chunk.len() == 1, cx)
                            .flex_1(),
                    );
                }
                list = list.child(line);
            }
            if groups[0].0 == "common" {
                for (i, fields) in arr(&m["ranks"]).iter().enumerate() {
                    let mut rank = col()
                        .gap_2()
                        .flex_shrink_0()
                        .child(note(format!("Rank {}", i + 1)));
                    for field in arr(fields) {
                        rank = rank.child(self.parameter_field(field, OP, None, cx));
                    }
                    list = list.child(rank);
                }
            }
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}

impl HiCode {
    pub fn dac_parameters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
        let f0 = self.state["project"]["family"] == "STM32F0";
        let mut extras = Vec::new();
        let mut shared = vec![];
        let mut channels = vec![];
        for (key, title) in [("out1", "DAC Out1 Settings"), ("out2", "DAC Out2 Settings")] {
            let Some((enable, rest)) = arr(&m[key]).split_first() else {
                continue;
            };
            shared.push(enable.clone());
            if rest.is_empty() {
                continue;
            }
            let mut fields = rest.to_vec();
            if rest
                .iter()
                .any(|f| txt(&f["key"]).ends_with("Trigger") && f["value"] == "None")
                && !rest
                    .iter()
                    .any(|f| txt(&f["key"]).ends_with("Wave") && f["value"] != "Disabled")
            {
                fields.retain(|f| !txt(&f["key"]).ends_with("Wave"));
            }
            if f0 {
                fields.retain(|f| {
                    if txt(&f["key"]).ends_with("Underrun")
                        || txt(&f["key"]).ends_with("Wave")
                        || txt(&f["key"]).ends_with("Amplitude")
                    {
                        let mut item = f.clone();
                        item["label"] =
                            json!(format!("{} · {}", key.to_uppercase(), txt(&f["label"])));
                        extras.push(item);
                        false
                    } else {
                        true
                    }
                });
            }
            fields.sort_by_key(|f| {
                if txt(&f["key"]).ends_with("Underrun") {
                    1
                } else if txt(&f["key"]).ends_with("Buffer") {
                    0
                } else {
                    2
                }
            });
            channels.push((title, fields));
        }
        if f0 {
            extras.extend_from_slice(arr(&m["common"]));
        } else {
            shared.extend_from_slice(arr(&m["common"]));
        }
        let mut groups = vec![("Parameters", shared)];
        groups.extend(channels);
        let mut list = scroll(format!("dac-{}", self.id)).gap_4();
        for chunk in groups.chunks(if wide { 2 } else { 1 }) {
            let mut line = div().flex().gap_4().flex_shrink_0();
            for (title, fields) in chunk {
                line = line.child(
                    self.field_card(title, fields, "dac-change", wide && chunk.len() == 1, cx)
                        .flex_1(),
                );
            }
            list = list.child(line);
        }
        if !extras.is_empty() {
            list = list.child(self.spl_options(&extras, "dac-change", wide, cx));
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}
