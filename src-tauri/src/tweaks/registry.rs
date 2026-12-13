use crate::error::AppError;
use std::io;
use winreg::{RegKey, enums::*};

#[derive(Debug, Clone, Copy)]
pub enum Hive {
    CurrentUser,
    LocalMachine,
}

/// Une valeur DWORD du registre et ses deux états.
#[derive(Debug)]
pub struct RegValue {
    pub hive: Hive,
    pub path: &'static str,
    pub value: &'static str,
    /// Valeur écrite quand l'optimisation est active.
    pub on: u32,
    /// Valeur écrite pour revenir en arrière ; `None` = supprimer la valeur (état Windows d'origine).
    pub off: Option<u32>,
    /// État de l'optimisation quand la valeur n'existe pas.
    pub default_on: bool,
}

impl RegValue {
    fn root(&self) -> RegKey {
        RegKey::predef(match self.hive {
            Hive::CurrentUser => HKEY_CURRENT_USER,
            Hive::LocalMachine => HKEY_LOCAL_MACHINE,
        })
    }

    /// Lit l'état actuel. Clé ou valeur absente : `default_on`.
    pub fn read(&self) -> Result<bool, AppError> {
        let value = self
            .root()
            .open_subkey_with_flags(self.path, KEY_READ)
            .and_then(|key| key.get_value::<u32, _>(self.value));
        match value {
            Ok(v) => Ok(v == self.on),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(self.default_on),
            Err(e) => Err(e.into()),
        }
    }

    /// Écrit l'état voulu. Sans droits admin sur HKLM : `AppError::NeedsAdmin`.
    pub fn write(&self, enabled: bool) -> Result<(), AppError> {
        match (enabled, self.off) {
            (true, _) => self.set(self.on),
            (false, Some(off)) => self.set(off),
            (false, None) => {
                let key = match self.root().open_subkey_with_flags(self.path, KEY_SET_VALUE) {
                    Ok(key) => key,
                    Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
                    Err(e) => return Err(e.into()),
                };
                match key.delete_value(self.value) {
                    Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.into()),
                    _ => Ok(()),
                }
            }
        }
    }

    fn set(&self, v: u32) -> Result<(), AppError> {
        let (key, _) = self.root().create_subkey_with_flags(self.path, KEY_SET_VALUE)?;
        key.set_value(self.value, &v)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOT: &str = r"Software\LauncherTests";

    fn value(off: Option<u32>) -> RegValue {
        RegValue {
            hive: Hive::CurrentUser,
            path: r"Software\LauncherTests\RegValue",
            value: "Flag",
            on: 2,
            off,
            default_on: false,
        }
    }

    /// Écrit dans HKCU\Software\LauncherTests puis supprime la clé.
    #[test]
    fn round_trip_in_hkcu() {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let _ = hkcu.delete_subkey_all(ROOT);

        let v = value(Some(1));
        assert!(!v.read().unwrap(), "valeur absente => default_on");
        v.write(true).unwrap();
        assert!(v.read().unwrap());
        v.write(false).unwrap();
        assert!(!v.read().unwrap());
        let raw: u32 = hkcu.open_subkey(v.path).unwrap().get_value("Flag").unwrap();
        assert_eq!(raw, 1);

        // off = None : revenir en arrière supprime la valeur.
        let v = value(None);
        v.write(true).unwrap();
        v.write(false).unwrap();
        assert!(hkcu.open_subkey(v.path).unwrap().get_value::<u32, _>("Flag").is_err());
        v.write(false).unwrap(); // déjà absente : pas d'erreur

        hkcu.delete_subkey_all(ROOT).unwrap();
    }
}
