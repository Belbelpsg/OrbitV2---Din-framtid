# OrbitV2 – Din framtid

Alla traineeprogram på ett ställe, med deadlines och dina egna ansökningar.

- `index.html`, `manifest.webmanifest`, `sw.js`, `icons/`: själva appen (GitHub Pages)
- `updater/`: skriptet som hämtar nya och ändrade program från TraineeGuiden
- `.github/workflows/update.yml`: kör skriptet varje natt kl 05:17

Hemligheter som behövs under Settings → Secrets and variables → Actions:
- `SUPABASE_URL`: projektets URL
- `SUPABASE_SERVICE_KEY`: Supabase **secret**-nyckeln (aldrig i koden!)
