# CyberPrint — Kiosk & Mobile Self-Service Printing

Fast, private, self-service counter printing system designed for Indian cyber cafes, print shops, and stationery stores.

## Features
- **Customer Mobile Portal (`index.html`)**: Customers scan a counter QR code, select files (PDF, JPG, PNG), configure print settings (Copies, B&W vs Color, Page Range), view the price, and receive a print token.
- **Operator Desk (`admin.html`)**: Shopkeeper dashboard with real-time queue management, audio alerts, daily revenue & page count counters, and direct 1-tap mobile printing.
- **Native GDI Print Agent (`agent/agent.py`)**: Runs silently in the background on the counter PC with zero terminal windows, native Windows Action Center Toast notifications, and automatic high-speed pigment black hardware optimization for Canon MegaTank printers.
- **Local Admin File Share**: On the counter PC, open `http://127.0.0.1:8085/admin-share` to create separate PC→phone download or phone→PC upload QR links. Each link is single-transfer and expires after five minutes.
- **PWA Mobile Install**: Can be installed on Android & iOS home screens as a standalone native app.

## Quick Start
1. Edit `config.js` and `agent/config.json` with your Supabase credentials.
2. In your Supabase SQL editor, run `supabase-setup.sql` once.
3. Create the dashboard/agent user in Supabase Auth, then add its UUID as an operator:
   `insert into public.operators (user_id) values ('YOUR_AUTH_USER_UUID');`
4. Host `index.html`, `admin.html`, `config.js`, `manifest.json`, and `sw.js` on GitHub Pages.
5. On the counter PC connected to the printer, double-click `agent/start-agent.bat`.

For local admin sharing, keep the counter PC and phone on the same Wi-Fi, then open the **Local Share Desk** button in the operator dashboard from the counter PC (or visit `http://127.0.0.1:8085/admin-share`).

For a production counter PC, set `CYBERPRINT_AGENT_EMAIL` and `CYBERPRINT_AGENT_PASSWORD` as Windows environment variables. They override the values in the ignored local `agent/config.json`, keeping the password out of a file.
