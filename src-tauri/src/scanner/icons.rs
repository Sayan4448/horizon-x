//! Extraction des icônes haute résolution (jusqu'à 256×256 PNG) depuis les exécutables Windows.

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::BufWriter,
    mem::size_of,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
};
use windows::{
    Win32::{
        Foundation::SIZE,
        Graphics::Gdi::{
            BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject,
            GetDIBits, GetObjectW, HBITMAP, HDC, HGDIOBJ,
        },
        System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize},
        UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY},
    },
    core::PCWSTR,
};

pub fn cache_dir() -> PathBuf {
    let dir = crate::settings::data_dir().join("cache").join("icons");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn cache_key(exe: &Path) -> String {
    let mut h = Sha256::new();
    h.update(exe.to_string_lossy().to_lowercase().as_bytes());
    if let Ok(m) = fs::metadata(exe) {
        h.update(m.len().to_le_bytes());
        if let Ok(t) = m.modified() {
            if let Ok(d) = t.duration_since(std::time::UNIX_EPOCH) {
                h.update(d.as_secs().to_le_bytes());
            }
        }
    }
    let bytes = h.finalize();
    bytes[..10].iter().map(|b| format!("{b:02x}")).collect()
}

/// Extrait l'icône d'un `.exe` en PNG et renvoie son chemin dans le cache local.
pub fn extract_exe_icon(exe: &Path) -> Option<String> {
    if !exe.is_file() {
        return None;
    }
    let out = cache_dir().join(format!("{}.png", cache_key(exe)));
    if out.is_file() && fs::metadata(&out).is_ok_and(|m| m.len() > 0) {
        return Some(out.to_string_lossy().into_owned());
    }
    let (w, h, rgba) = extract_rgba(exe)?;
    let tmp = out.with_extension("png.tmp");
    {
        let file = fs::File::create(&tmp).ok()?;
        let mut encoder = png::Encoder::new(BufWriter::new(file), w, h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&rgba).ok()?;
    }
    let _ = fs::rename(&tmp, &out);
    Some(out.to_string_lossy().into_owned())
}

struct ComGuard(bool);
impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

struct BitmapGuard(HBITMAP);
impl Drop for BitmapGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(HGDIOBJ(self.0.0));
        }
    }
}

struct DcGuard(HDC);
impl Drop for DcGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteDC(self.0);
        }
    }
}

fn extract_rgba(exe: &Path) -> Option<(u32, u32, Vec<u8>)> {
    let wide: Vec<u16> = exe.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let _com = ComGuard(hr.is_ok());

        let factory: IShellItemImageFactory =
            SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
        let hbmp = factory
            .GetImage(SIZE { cx: 256, cy: 256 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK)
            .ok()?;
        let _bmp = BitmapGuard(hbmp);

        let mut bm = BITMAP::default();
        if GetObjectW(HGDIOBJ(hbmp.0), size_of::<BITMAP>() as i32, Some((&mut bm as *mut BITMAP).cast())) == 0 {
            return None;
        }
        let (w, h) = (bm.bmWidth, bm.bmHeight);
        if w <= 0 || h <= 0 {
            return None;
        }

        let hdc = CreateCompatibleDC(None);
        if hdc.is_invalid() {
            return None;
        }
        let _dc = DcGuard(hdc);

        let mut bi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                // Négatif = ordre haut-vers-bas.
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
        let lines = GetDIBits(hdc, hbmp, 0, h as u32, Some(buf.as_mut_ptr().cast()), &mut bi, DIB_RGB_COLORS);
        if lines == 0 {
            return None;
        }

        let mut any_alpha = false;
        let mut any_color = false;
        for px in buf.chunks_exact_mut(4) {
            px.swap(0, 2); // BGRA -> RGBA
            if px[3] != 0 {
                any_alpha = true;
            }
            if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                any_color = true;
            }
        }
        if !any_color {
            return None;
        }
        if !any_alpha {
            // Ancienne icône sans canal alpha : pixels non noirs rendus opaques.
            for px in buf.chunks_exact_mut(4) {
                if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                    px[3] = 255;
                }
            }
        } else {
            // Dé-prémultiplie l'alpha renvoyé par IShellItemImageFactory.
            for px in buf.chunks_exact_mut(4) {
                let a = px[3] as u16;
                if a > 0 && a < 255 {
                    px[0] = ((px[0] as u16 * 255) / a).min(255) as u8;
                    px[1] = ((px[1] as u16 * 255) / a).min(255) as u8;
                    px[2] = ((px[2] as u16 * 255) / a).min(255) as u8;
                }
            }
        }

        Some((w as u32, h as u32, buf))
    }
}
