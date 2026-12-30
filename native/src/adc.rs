use super::*;

const OP: &str = "adc-change";

impl HiCode {
    pub fn adc_parameters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
        let mut panels = vec![];
        for (key, title) in [
            ("common", "ADC_Common_Settings"),
            ("basic", "ADC_Settings"),
            ("regular", "ADC_Regular_ConversionMode"),
            ("injected", "ADC_Injected_ConversionMode"),
            ("watch", "WatchDog"),
        ] {
            if arr(&m[key]).is_empty() {
                continue;
            }
            let mut group = self.field_card(title, arr(&m[key]), OP, wide && key == "watch", cx);
            if key == "regular" {
                for (i, fields) in arr(&m["ranks"]).iter().enumerate() {
                    let mut rank = card().p_3().bg(rgb(BG)).flex_shrink_0().child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(format!("Rank {}", i + 1)),
                    );
                    for field in arr(fields) {
                        rank = rank.child(self.parameter_field(field, OP, None, cx))
                    }
                    group = group.child(rank)
                }
            }
            panels.push(group)
        }
        let mut list = scroll(format!("adc-{}", self.id)).gap_4();
        let mut cards = panels.into_iter();
        while let Some(first) = cards.next() {
            if wide && let Some(second) = cards.next() {
                list = list.child(
                    div()
                        .flex()
                        .gap_4()
                        .flex_shrink_0()
                        .child(first.flex_1().min_w_0())
                        .child(second.flex_1().min_w_0()),
                );
            } else {
                list = list.child(first)
            }
        }
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}

impl HiCode {
    pub fn dac_parameters(&self, m: &V, wide: bool, cx: &mut Cx) -> Div {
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
        shared.extend_from_slice(arr(&m["common"]));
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
        self.control_enter(col().flex_1().min_h_0().child(list))
    }
}
