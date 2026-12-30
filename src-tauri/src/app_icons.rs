use base64::prelude::*;
use std::{
    collections::VecDeque,
    mem::size_of,
    time::{Duration, Instant},
};
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::SIZE,
        Graphics::Gdi::{
            DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
            BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
        },
        System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
        UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_ICONONLY},
    },
};

const LIMIT: usize = 128;
#[derive(Default)]
pub struct Cache(VecDeque<(String, Instant, Option<String>)>);

impl Cache {
    pub fn get(&mut self, id: &str, load: impl FnOnce(&str) -> Option<String>) -> Option<String> {
        if let Some(i) = self.0.iter().position(|e| e.0 == id) {
            let entry = self.0.remove(i)?;
            let ttl = if entry.2.is_some() { 300 } else { 30 };
            if entry.1.elapsed() < Duration::from_secs(ttl) {
                let result = entry.2.clone();
                self.0.push_back(entry);
                return result;
            }
        }
        let result = load(id);
        if self.0.len() == LIMIT {
            self.0.pop_front();
        }
        self.0
            .push_back((id.to_owned(), Instant::now(), result.clone()));
        result
    }
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}
struct Bitmap(HBITMAP);
impl Drop for Bitmap {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.0);
        }
    }
}

pub fn extract(id: &str) -> Option<String> {
    let path = HSTRING::from(format!(r"shell:AppsFolder\{id}"));
    let mut bitmap = BITMAP::default();
    let mut info = BITMAPINFO::default();
    let mut pixels;
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
        let _apartment = Apartment;
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&path, None).ok()?;
        let handle = Bitmap(
            item.GetImage(SIZE { cx: 40, cy: 40 }, SIIGBF_ICONONLY)
                .ok()?,
        );
        let size = size_of::<BITMAP>() as i32;
        if GetObjectW(handle.0, size, Some((&mut bitmap as *mut BITMAP).cast())) != size
            || !(1..=128).contains(&bitmap.bmWidth)
            || !(1..=128).contains(&bitmap.bmHeight)
        {
            return None;
        }
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: bitmap.bmWidth,
            biHeight: -bitmap.bmHeight,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        };
        pixels = vec![0u8; (bitmap.bmWidth * bitmap.bmHeight * 4) as usize];
        let dc = GetDC(None);
        if dc.is_invalid() {
            return None;
        }
        let lines = GetDIBits(
            dc,
            handle.0,
            0,
            bitmap.bmHeight as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, dc);
        if lines != bitmap.bmHeight {
            return None;
        }
    }
    let pixels = pixels.as_chunks_mut::<4>().0;
    let opaque = pixels.iter().all(|p| p[3] == 0);
    for pixel in pixels.iter_mut() {
        pixel.swap(0, 2);
        if opaque {
            pixel[3] = 255;
        }
        let a = u32::from(pixel[3]);
        if (1..255).contains(&a) {
            for c in &mut pixel[..3] {
                *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, bitmap.bmWidth as u32, bitmap.bmHeight as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .ok()?
        .write_image_data(pixels.as_flattened())
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_reuses_results_and_bounds_memory() {
        let mut cache = Cache::default();
        cache.get("missing", |_| None);
        assert!(cache.get("missing", |_| panic!()).is_none());
        for i in 0..LIMIT {
            cache.get(&i.to_string(), |s| Some(s.to_owned()));
        }
        assert_eq!(cache.0.len(), LIMIT);
        assert_eq!(cache.get("1", |_| panic!()).as_deref(), Some("1"));
        assert_eq!(
            cache.get("missing", |_| Some("retry".into())).as_deref(),
            Some("retry")
        );
    }
}
