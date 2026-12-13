//! Lancement de programmes système (sans fenêtre console) et droits administrateur.

use crate::error::AppError;
use std::{
    os::windows::process::CommandExt,
    process::{Command, Output},
};

/// Empêche l'ouverture d'une console noire pour chaque processus lancé.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// Lance un programme et renvoie sa sortie ; code de sortie non nul = erreur.
pub fn run(program: &str, args: &[&str]) -> Result<Output, AppError> {
    let out = command(program).args(args).output()?;
    if out.status.success() {
        Ok(out)
    } else {
        Err(AppError::Io(format!(
            "{program} a échoué : {}{}",
            String::from_utf8_lossy(&out.stdout).trim(),
            String::from_utf8_lossy(&out.stderr).trim()
        )))
    }
}

/// Niveau d'intégrité élevé (SID S-1-16-12288) = processus administrateur.
pub fn is_elevated() -> bool {
    run("whoami", &["/groups"])
        .map(|o| String::from_utf8_lossy(&o.stdout).contains("S-1-16-12288"))
        .unwrap_or(false)
}

/// Relance l'exécutable courant via UAC. L'appelant ferme ensuite l'instance actuelle.
pub fn relaunch_as_admin() -> Result<(), AppError> {
    let exe = std::env::current_exe()?;
    // Chaîne PowerShell entre apostrophes : on double celles du chemin.
    let path = exe.to_string_lossy().replace('\'', "''");
    run(
        "powershell",
        &["-NoProfile", "-Command", &format!("Start-Process -FilePath '{path}' -Verb RunAs")],
    )
    .map_err(|_| AppError::Io("élévation refusée ou annulée".into()))?;
    Ok(())
}
