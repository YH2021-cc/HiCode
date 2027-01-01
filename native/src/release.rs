//! Fetch only the dedicated GPUI channel. Keep the updater process idle until download.
use crate::{engine, txt};
use anyhow::{Context, Result, bail, ensure};
use semver::Version;
use serde_json::{Value as V, json};
use std::{
    ffi::c_void,
    fs, io,
    ptr::{null, null_mut},
    time::{Duration, Instant},
};
use windows_sys::Win32::Networking::WinHttp::*;

struct Handle(*mut c_void);
impl Handle {
    fn new(ptr: *mut c_void) -> io::Result<Self> {
        if ptr.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Self(ptr))
        }
    }
    fn header(&self, key: u32) -> Option<String> {
        let mut buf = [0u16; 512];
        let mut size = std::mem::size_of_val(&buf) as u32;
        // The synchronous request lives through the call, and size is in bytes.
        unsafe {
            if WinHttpQueryHeaders(
                self.0,
                key,
                null(),
                buf.as_mut_ptr().cast(),
                &mut size,
                null_mut(),
            ) == 0
            {
                return None;
            }
        }
        String::from_utf16(buf.get(..size as usize / 2)?).ok()
    }
}
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            WinHttpCloseHandle(self.0);
        }
    }
}
fn wide(v: &str) -> Vec<u16> {
    v.encode_utf16().chain(Some(0)).collect()
}
fn check(status: i32) -> io::Result<()> {
    if status == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
struct Response {
    status: u16,
    etag: Option<String>,
    retry_after: bool,
    body: Vec<u8>,
}
fn get(etag: Option<&str>, deadline: Instant) -> Result<Response> {
    let mut body = vec![];
    let mut reply = transfer(
        "api.github.com",
        "/repos/YH2021-cc/HiCode/releases?per_page=100",
        etag,
        deadline,
        |part| {
            ensure!(body.len() + part.len() <= 16 * 1024 * 1024, "版本信息过大");
            body.extend_from_slice(part);
            Ok(())
        },
    )?;
    reply.body = body;
    Ok(reply)
}
pub fn download(url: &str, sink: impl FnMut(&[u8]) -> Result<()>) -> Result<()> {
    let path = url
        .strip_prefix("https://github.com")
        .filter(|p| p.starts_with("/YH2021-cc/HiCode/releases/download/gpui-v"))
        .context("无效的更新地址")?;
    let response = transfer(
        "github.com",
        path,
        None,
        Instant::now() + Duration::from_secs(300),
        sink,
    )?;
    ensure!(response.status == 200, "下载失败 HTTP {}", response.status);
    Ok(())
}
fn transfer(
    host: &str,
    path: &str,
    etag: Option<&str>,
    deadline: Instant,
    mut sink: impl FnMut(&[u8]) -> Result<()>,
) -> Result<Response> {
    let mut headers = if host == "github.com" {
        "Accept: application/octet-stream\r\n"
    } else {
        "Accept: application/vnd.github+json\r\n"
    }
    .to_owned();
    if let Some(tag) = etag {
        ensure!(!tag.chars().any(char::is_control), "无效更新缓存标识");
        headers.push_str(&format!("If-None-Match: {tag}\r\n"));
    }
    let headers = wide(&headers);
    let millis = deadline
        .saturating_duration_since(Instant::now())
        .as_millis()
        .clamp(1, 12000) as i32;
    // Synchronous WinHTTP handles are dropped in reverse order. All buffers are
    // owned here, null-terminated where required, and never retained asynchronously.
    unsafe {
        let session = Handle::new(WinHttpOpen(
            wide("HiCode-GPUI").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ))?;
        check(WinHttpSetTimeouts(
            session.0, millis, millis, millis, millis,
        ))?;
        let connection = Handle::new(WinHttpConnect(session.0, wide(host).as_ptr(), 443, 0))?;
        let request = Handle::new(WinHttpOpenRequest(
            connection.0,
            wide("GET").as_ptr(),
            wide(path).as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        check(WinHttpSendRequest(
            request.0,
            headers.as_ptr(),
            (headers.len() - 1) as u32,
            null(),
            0,
            0,
            0,
        ))?;
        check(WinHttpReceiveResponse(request.0, null_mut()))?;
        let status = request
            .header(WINHTTP_QUERY_STATUS_CODE)
            .context("缺少 HTTP 状态码")?
            .parse()?;
        let response = Response {
            status,
            etag: request.header(WINHTTP_QUERY_ETAG),
            retry_after: request.header(WINHTTP_QUERY_RETRY_AFTER).is_some(),
            body: Vec::new(),
        };
        if status == 200 {
            let mut buf = [0u8; 16384];
            loop {
                ensure!(Instant::now() < deadline, "更新检查超时");
                let mut count = 0;
                check(WinHttpReadData(
                    request.0,
                    buf.as_mut_ptr().cast(),
                    buf.len() as u32,
                    &mut count,
                ))?;
                if count == 0 {
                    break;
                }
                sink(&buf[..count as usize])?;
            }
        }
        Ok(response)
    }
}
#[derive(Default)]
pub struct Channel {
    etag: Option<String>,
    cached: V,
    asset: Option<V>,
}
impl Channel {
    pub fn download(&self) -> Result<V> {
        self.asset.clone().context("请先检查可用更新")
    }
    pub fn check(&mut self) -> Result<V> {
        self.asset = None;
        let root = engine::portable();
        if let Some(dir) = &root {
            let path = dir.join("native/update-error.txt");
            if let Ok(message) = fs::read_to_string(&path) {
                fs::remove_file(path)?;
                return Ok(json!({"failure":format!("上次安装未完成。\n{message}")}));
            }
        }
        self.refresh(env!("CARGO_PKG_VERSION"), root.is_some(), get)
    }
    fn refresh(
        &mut self,
        current: &str,
        portable: bool,
        mut request: impl FnMut(Option<&str>, Instant) -> Result<Response>,
    ) -> Result<V> {
        self.asset = None;
        let deadline = Instant::now() + Duration::from_secs(12);
        for attempt in 0..3 {
            if attempt != 0 {
                std::thread::sleep(Duration::from_millis(300 * attempt))
            }
            ensure!(Instant::now() < deadline, "更新检查超时");
            let reply = match request(self.etag.as_deref(), deadline) {
                Err(e) if attempt < 2 && e.is::<io::Error>() => continue,
                result => result.context("无法获取 HiCode 版本信息")?,
            };
            match reply.status {
                304 if self.etag.is_some() => break,
                502..=504 if !reply.retry_after && attempt < 2 => continue,
                200 => {
                    let releases: V =
                        serde_json::from_slice(&reply.body).context("更新列表无法解析")?;
                    self.cached =
                        crate::core_ops::release(&json!({"releases":releases,"current":current}))?;
                    self.etag = reply
                        .etag
                        .filter(|s| !s.is_empty() && !s.chars().any(char::is_control));
                    break;
                }
                status => bail!("获取版本信息失败 HTTP {status}"),
            }
        }
        let v = &self.cached;
        let available =
            !v.is_null() && Version::parse(txt(&v["version"]))? > Version::parse(current)?;
        if available && portable {
            self.asset = Some(v.clone())
        }
        Ok(
            json!({"version":v["version"],"available":available,"portable":portable,"notes":v["notes"],"size":v["size"]}),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cached_manifest_and_failed_check() -> Result<()> {
        let mut c = Channel::default();
        let manifest = json!([{"tag_name":"gpui-v2.1.0","assets":[{"name":"HiCode-GPUI-win-x64.zip","digest":format!("sha256:{}","a".repeat(64)),"size":800,"browser_download_url":"https://github.com/YH2021-cc/HiCode/releases/download/gpui-v2.1.0/HiCode-GPUI-win-x64.zip"}]}]);
        let mut attempt = 0;
        let mut request = |tag: Option<&str>, _: Instant| {
            attempt += 1;
            if attempt >= 3 {
                assert_eq!(tag, Some("test"))
            }
            Ok(Response {
                status: match attempt {
                    1 => 503,
                    2 => 200,
                    3 => 304,
                    _ => 403,
                },
                body: manifest.to_string().into_bytes(),
                etag: Some("test".into()),
                retry_after: false,
            })
        };
        for _ in 0..2 {
            let status = c.refresh("2.0.0", true, &mut request)?;
            assert_eq!(status["available"], true);
            assert_eq!(c.download()?["version"], "2.1.0");
        }
        assert!(c.refresh("2.0.0", true, &mut request).is_err());
        assert!(c.download().is_err());
        Ok(())
    }
}
