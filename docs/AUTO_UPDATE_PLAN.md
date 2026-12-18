# Auto-Update Strategy Plan (Future Releases)

Auto-updates are **disabled by default** in v1 so offline stores never experience unexpected network calls or broken mid-shift restarts.

## Proposed Rollout (v1.1+)
1. Package signed Windows NSIS installers (`electron-builder`) and publish `latest.yml` + `.exe` artifacts to a static HTTPS release host or GitHub Releases.
2. Integrate `electron-updater` behind an opt-in setting (`updates.enabled = false` by default).
3. Check for updates only when explicitly clicked in **Configuración** or once per day **only** if opted in.
4. Never install automatically during an open `cash_session`: download in background and prompt the owner to restart **after** closing the shift (*Corte de caja*).
5. Always trigger a local SQLite backup before applying any update that includes new schema migrations.
