CyberPrint - print agent (Windows Python)
==============================================

WHAT IT DOES
  Runs silently on the counter PC in the background. Every 3 seconds it checks Supabase for
  print requests submitted by customers. When a new job arrives:
    1. Sounds an audio alert chime.
    2. Sends a Windows 10/11 Action Center Toast notification.
    3. Displays an interactive floating notification card at the bottom-right of your screen:
         - Click "Print Nikalo (Y)" or press Enter/Y to print immediately.
         - Click "Reject Karo (N)" or press Esc/N to reject.
    4. Prints directly via native Windows GDI to your printer (PDF, JPG, PNG, BMP).
    5. No black terminal window required!

HOW TO RUN
  - start-agent.bat : Double-click to start the agent silently in the BACKGROUND.
  - stop-agent.bat  : Double-click to stop the background agent anytime.
  - run-agent.bat   : Double-click if you want to run in CONSOLE mode for debugging.

AUTO-START WITH WINDOWS (OPTIONAL)
  To start the background agent automatically when your PC boots:
    1. Press Win + R, type `shell:startup` and press Enter.
    2. Right-click `start-agent.bat`, click "Create shortcut", and paste the shortcut into that startup folder.

FILES
  agent.py          the Python print agent
  config.json       your settings (Supabase URL, anon key, operator email/password, printer name)
  start-agent.bat   starts background agent silently (no console window)
  stop-agent.bat    stops the background agent
  run-agent.bat     runs in terminal window (console mode)
  agent.log         execution logs and print history

LOCAL ADMIN FILE SHARE
  After the agent starts, open this URL only on the counter PC:
    http://127.0.0.1:8085/admin-share
  - PC → Phone: select a file and scan the generated download QR with the phone.
  - Phone → PC: generate an upload QR; received files are saved in
    downloads\mobile_from_phone.
  Keep both devices on the same Wi-Fi. Each QR is a single-transfer link that
  expires after 5 minutes. It does not expose printing, jobs, or the dashboard.

SECURITY
  For production, set CYBERPRINT_AGENT_EMAIL and CYBERPRINT_AGENT_PASSWORD as
  Windows environment variables. They override config.json so the password does
  not need to be stored in a file. config.json is local and ignored by Git.
