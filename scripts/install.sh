#!/usr/bin/env bash
# HashAsis local install (server + web app). For the APK, use GitHub Actions or Android Studio.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m pip install --user -r requirements.txt
echo "Installed. Run the server with:  python3 -m hashassis.server"
echo "Then open: http://127.0.0.1:8765"
