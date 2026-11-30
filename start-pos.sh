#!/usr/bin/env bash
# Starts Blackbird POS: the server and the app together, then opens the browser.
# Run it from the desktop shortcut or with ./start-pos.sh. Ctrl+C (or closing the
# terminal window) stops everything.

cd "$(dirname "$(readlink -f "$0")")" || exit 1

# A desktop shortcut doesn't load your shell setup, so find Node if it came from nvm
if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node 20.19 or newer from https://nodejs.org"
  read -r -p "Press Enter to close..." _
  exit 1
fi

# Already running? Just open the browser instead of starting a second copy
if node -e "fetch('http://localhost:3001/api/days/current').then(()=>process.exit(0),()=>process.exit(1))" 2>/dev/null; then
  echo "Blackbird POS is already running."
  xdg-open http://localhost:5173 >/dev/null 2>&1 &
  sleep 1
  exit 0
fi

npm start
status=$?

# If it stopped because of an error, keep the window open so the message can be read
if [ $status -ne 0 ]; then
  read -r -p "Blackbird POS stopped with an error (see above). Press Enter to close..." _
fi
exit $status
