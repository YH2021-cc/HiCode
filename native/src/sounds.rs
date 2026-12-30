use super::Action;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Cue {
    Press,
    Primary,
    Tab,
    Option,
    On,
    Off,
}

pub fn button(key: &str, action: &Action) -> Cue {
    if key.starts_with("primary:") {
        return Cue::Primary;
    }
    if key.starts_with("toggle") {
        if let Action::Gate(_, on) = action {
            return if *on { Cue::On } else { Cue::Off };
        }
        if let Action::Request(op, data) = action {
            let on = match *op {
                "system-change" => data["on"] == true || data["value"] == "Enabled",
                "middleware-toggle" => data["value"] == true,
                "usb-edit" => data["value"] == "Enabled",
                _ => data["mode"].is_string(),
            };
            return if on { Cue::On } else { Cue::Off };
        }
    }
    match action {
        Action::Tab(_)
        | Action::ParameterTab(..)
        | Action::Go(_)
        | Action::PinTab(_)
        | Action::Section(_)
        | Action::Family(_)
        | Action::Group(_)
        | Action::ToggleRoutes
        | Action::Fold(_) => Cue::Tab,
        Action::MemoryPin(_)
        | Action::Pin(_)
        | Action::Edit(_)
        | Action::Choose(_)
        | Action::IrqCheck(_, _)
        | Action::File(_)
        | Action::Select(_) => Cue::Option,
        _ => Cue::Press,
    }
}

// PlaySoundW keeps the PCM pointer until playback finishes. Embedded bytes have
// static lifetime and a rapid second click replaces the first without a queue.
#[cfg(windows)]
pub fn play(cue: Cue) {
    let _ = play_pcm(cue);
}

#[cfg(windows)]
fn play_pcm(cue: Cue) -> bool {
    #[link(name = "winmm")]
    unsafe extern "system" {
        fn PlaySoundW(sound: *const u16, module: *mut core::ffi::c_void, flags: u32) -> i32;
    }
    let wav: &'static [u8] = match cue {
        Cue::Press => include_bytes!("../../app/renderer/src/sounds/press.wav"),
        Cue::Primary => include_bytes!("../../app/renderer/src/sounds/primary.wav"),
        Cue::Tab => include_bytes!("../../app/renderer/src/sounds/tab.wav"),
        Cue::Option => include_bytes!("../../app/renderer/src/sounds/option.wav"),
        Cue::On => include_bytes!("../../app/renderer/src/sounds/on.wav"),
        Cue::Off => include_bytes!("../../app/renderer/src/sounds/off.wav"),
    };
    const ASYNC_MEMORY_NODEFAULT: u32 = 1 | 4 | 2;
    unsafe {
        PlaySoundW(
            wav.as_ptr().cast(),
            core::ptr::null_mut(),
            ASYNC_MEMORY_NODEFAULT,
        ) != 0
    }
}
#[cfg(not(windows))]
pub fn play(_: Cue) {}

#[cfg(all(test, windows))]
#[test]
fn play_all_clicks_on_demand() {
    if std::env::var_os("HICODE_TEST_AUDIO").is_none() {
        return;
    }
    for cue in [
        Cue::Press,
        Cue::Primary,
        Cue::Tab,
        Cue::Option,
        Cue::On,
        Cue::Off,
    ] {
        assert!(play_pcm(cue), "WinMM failed to start {cue:?}");
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
}

#[test]
fn switch_and_navigation_use_distinct_cues() {
    use serde_json::json;
    assert_eq!(
        button(
            "toggleDCMI",
            &Action::Request("set-peripheral", json!({"mode":"Enabled"}))
        ),
        Cue::On
    );
    assert_eq!(
        button(
            "toggleDCMI",
            &Action::Request("set-peripheral", json!({"mode":null}))
        ),
        Cue::Off
    );
    assert_ne!(
        button("tab", &Action::Tab(1)),
        button("primary:configure", &Action::Commit)
    );
}
