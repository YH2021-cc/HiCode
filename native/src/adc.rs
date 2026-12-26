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
            let mut group = self.parameter_group(title, &m[key], OP, cx);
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
        col().flex_1().min_h_0().child(list)
    }
}
