//! Compteurs de performance Windows (PDH) pour le GPU : sysinfo ne le mesure pas.
//! Ce sont les mêmes compteurs que l'onglet Performances du Gestionnaire des tâches.

use windows::{
    Win32::System::Performance::{
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA, PdhAddEnglishCounterW,
        PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
    },
    core::{PCWSTR, w},
};

pub struct GpuCounters {
    query: PDH_HQUERY,
    usage: PDH_HCOUNTER,
    vram: PDH_HCOUNTER,
}

// Les handles PDH sont utilisables depuis n'importe quel thread ; l'accès est sérialisé par le Mutex du moniteur.
unsafe impl Send for GpuCounters {}

impl GpuCounters {
    pub fn open() -> Option<Self> {
        unsafe {
            let mut query = PDH_HQUERY::default();
            if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0 {
                return None;
            }
            let (mut usage, mut vram) = (PDH_HCOUNTER::default(), PDH_HCOUNTER::default());
            let ok = PdhAddEnglishCounterW(query, w!("\\GPU Engine(*engtype_3D)\\Utilization Percentage"), 0, &mut usage) == 0
                && PdhAddEnglishCounterW(query, w!("\\GPU Adapter Memory(*)\\Dedicated Usage"), 0, &mut vram) == 0;
            if !ok {
                PdhCloseQuery(query);
                return None;
            }
            // Premier relevé : les compteurs de taux ont besoin de deux points.
            PdhCollectQueryData(query);
            Some(Self { query, usage, vram })
        }
    }

    fn sum(counter: PDH_HCOUNTER) -> Option<f64> {
        unsafe {
            let (mut size, mut count) = (0u32, 0u32);
            if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, None) != PDH_MORE_DATA {
                return None;
            }
            // Tampon aligné sur la structure : PDH y écrit aussi les noms d'instances.
            let item = std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let mut buf: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = Vec::with_capacity((size as usize).div_ceil(item));
            if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, Some(buf.as_mut_ptr())) != 0 {
                return None;
            }
            buf.set_len(count as usize);
            Some(buf.iter().filter(|i| i.FmtValue.CStatus == 0).map(|i| i.FmtValue.Anonymous.doubleValue).sum())
        }
    }

    /// (utilisation 3D en %, mémoire vidéo dédiée utilisée en octets)
    pub fn sample(&mut self) -> (Option<f32>, Option<u64>) {
        unsafe {
            if PdhCollectQueryData(self.query) != 0 {
                return (None, None);
            }
        }
        (
            Self::sum(self.usage).map(|v| v.clamp(0.0, 100.0) as f32),
            Self::sum(self.vram).map(|v| v.max(0.0) as u64),
        )
    }
}

impl Drop for GpuCounters {
    fn drop(&mut self) {
        unsafe {
            PdhCloseQuery(self.query);
        }
    }
}
