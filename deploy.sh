#!/usr/bin/env bash
# Builds one of the apps and installs and launches it on an LG TV.
#
#   ./deploy.sh fractal        # the fractal zoom
#   ./deploy.sh color          # the psychedelic light show
#   ./deploy.sh color w6       # name the TV when more than one is on
#
# The TV must have Developer Mode on (Developer Mode app > Dev Mode Status). Sessions
# expire after 50 hours unless extended in that app. Each TV's ssh key has a passphrase,
# shown in its Developer Mode app; ssh asks for it unless TV_PASSPHRASE is set. The
# first deploy to a TV also needs Key Server switched on in that app, to fetch the key.
#
# Node cannot reach LAN hosts from some macOS terminals (Local Network privacy), so the
# webOS CLI talks to the TV through an ssh tunnel on localhost.
set -euo pipefail

TV_SSH_PORT=9922
TV_KEY_SERVER_PORT=9991
TVS="cx w6"

usage() {
  echo "usage: ./deploy.sh <fractal|color> [cx|w6]" >&2
  exit 2
}

fail() {
  echo "deploy: $*" >&2
  exit 1
}

# Sets IP, KEY, TUNNEL_PORT and DEVICE (the webOS CLI's name for the TV).
profile() {
  case "$1" in
    cx) IP=192.168.1.98 KEY="$HOME/.ssh/tv_webos" TUNNEL_PORT=9923 DEVICE=tv ;;
    w6) IP=192.168.1.105 KEY="$HOME/.ssh/tv_w6_webos" TUNNEL_PORT=9924 DEVICE=w6 ;;
    *) usage ;;
  esac
}

reachable() {
  nc -z -G 2 "$1" "$TV_SSH_PORT" 2>/dev/null
}

APP="${1:-}"
case "$APP" in
  fractal | color) ;;
  *) usage ;;
esac

cd "$(dirname "$0")"
command -v ares-install >/dev/null || fail "webOS CLI not found; install it with: npm install -g @webos-tools/cli"

TV="${2:-}"
if [ -z "$TV" ]; then
  FOUND=""
  for candidate in $TVS; do
    profile "$candidate"
    if reachable "$IP"; then FOUND="$FOUND $candidate"; fi
  done
  set -- $FOUND
  [ $# -gt 0 ] || fail "no TV has its developer port open. Turn one on, open the Developer Mode app and switch Dev Mode Status on."
  [ $# -eq 1 ] || fail "more than one TV is on ($*); name one: ./deploy.sh $APP $1"
  TV="$1"
fi
profile "$TV"
IP="${TV_IP:-$IP}"
reachable "$IP" || fail "no developer port at $IP:$TV_SSH_PORT. Turn the $TV on, open the Developer Mode app and switch Dev Mode Status on (set TV_IP if its address changed)."

if [ ! -f "$KEY" ]; then
  echo "deploy: fetching the $TV's ssh key"
  curl -fsS -m 10 "http://$IP:$TV_KEY_SERVER_PORT/webos_rsa" -o "$KEY" ||
    fail "could not fetch the key; switch Key Server on in the $TV's Developer Mode app and retry"
  chmod 600 "$KEY"
fi

if ! nc -z -G 2 127.0.0.1 "$TUNNEL_PORT" 2>/dev/null; then
  echo "deploy: opening ssh tunnel to the $TV at $IP"
  SSH_OPTS=(-N -f -p "$TV_SSH_PORT" -i "$KEY" -o IdentitiesOnly=yes -o ConnectTimeout=8
    -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR
    -o HostKeyAlgorithms=+ssh-rsa -o PubkeyAcceptedAlgorithms=+ssh-rsa
    -L "$TUNNEL_PORT:127.0.0.1:$TV_SSH_PORT")
  if [ -n "${TV_PASSPHRASE:-}" ]; then
    ASKPASS="$(mktemp)"
    trap 'rm -f "$ASKPASS"' EXIT
    printf '#!/bin/sh\nprintf "%%s\\n" "$TV_PASSPHRASE"\n' >"$ASKPASS"
    chmod 700 "$ASKPASS"
    TV_PASSPHRASE="$TV_PASSPHRASE" SSH_ASKPASS="$ASKPASS" SSH_ASKPASS_REQUIRE=force \
      ssh "${SSH_OPTS[@]}" "prisoner@$IP" || fail "ssh tunnel failed; check the passphrase"
  else
    ssh "${SSH_OPTS[@]}" "prisoner@$IP" || fail "ssh tunnel failed; check the passphrase"
  fi
  nc -z -G 3 127.0.0.1 "$TUNNEL_PORT" 2>/dev/null || fail "ssh tunnel did not come up"
fi

if ! ares-setup-device --list | grep -q "^$DEVICE .*127\.0\.0\.1:$TUNNEL_PORT"; then
  [ -n "${TV_PASSPHRASE:-}" ] || fail "the webOS CLI has no '$DEVICE' device yet; rerun once with TV_PASSPHRASE=<passphrase from the $TV's Developer Mode app> to register it"
  ACTION=--add
  if ares-setup-device --list | grep -q "^$DEVICE "; then ACTION=--modify; fi
  ares-setup-device "$ACTION" "$DEVICE" -i "host=127.0.0.1" -i "port=$TUNNEL_PORT" -i "username=prisoner" \
    -i "privatekey=$(basename "$KEY")" -i "passphrase=$TV_PASSPHRASE"
fi

[ -d node_modules ] || npm install
npx tsc --noEmit
APP="$APP" npx vite build
APP_ID="$(node -p "require('./dist/$APP/appinfo.json').id")"
rm -rf "build/$APP"
SERVICE="apps/$APP/service"
if [ -d "$SERVICE" ]; then
  ares-package "dist/$APP" "$SERVICE" -o "build/$APP"
else
  ares-package "dist/$APP" -o "build/$APP"
fi
ares-install --device "$DEVICE" "build/$APP"/*.ipk
ares-launch --device "$DEVICE" "$APP_ID"
echo "deploy: launched $APP_ID on the $TV ($IP)"
