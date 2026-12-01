#!/usr/bin/env bash
# Builds the app and installs and launches it on the LG CX.
#
#   ./deploy.sh
#
# The TV must have Developer Mode on (Developer Mode app > Dev Mode Status). Sessions
# expire after 50 hours unless extended in that app. The ssh key's passphrase is the one
# the Developer Mode app shows; ssh asks for it unless TV_PASSPHRASE is set.
#
# Node cannot reach LAN hosts from some macOS terminals (Local Network privacy), so the
# webOS CLI talks to the TV through an ssh tunnel on localhost.
set -euo pipefail

TV_IP="${TV_IP:-192.168.1.98}"
TV_SSH_PORT=9922
TV_KEY_SERVER_PORT=9991
TUNNEL_PORT="${TUNNEL_PORT:-9923}"
KEY="${TV_KEY:-$HOME/.ssh/tv_webos}"
DEVICE=tv
APP_ID=com.shuyangli.fractals

cd "$(dirname "$0")"

fail() {
  echo "deploy: $*" >&2
  exit 1
}

command -v ares-install >/dev/null || fail "webOS CLI not found; install it with: npm install -g @webos-tools/cli"

if ! nc -z -G 3 "$TV_IP" "$TV_SSH_PORT" 2>/dev/null; then
  fail "no developer port at $TV_IP:$TV_SSH_PORT. Turn the TV on, open the Developer Mode app and switch Dev Mode Status on (set TV_IP if the address changed)."
fi

if [ ! -f "$KEY" ]; then
  echo "deploy: fetching the TV's ssh key (Key Server must be on in the Developer Mode app)"
  curl -fsS -m 10 "http://$TV_IP:$TV_KEY_SERVER_PORT/webos_rsa" -o "$KEY" || fail "could not fetch the key from the TV's Key Server"
  chmod 600 "$KEY"
fi

if ! nc -z -G 2 127.0.0.1 "$TUNNEL_PORT" 2>/dev/null; then
  echo "deploy: opening ssh tunnel to $TV_IP"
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
      ssh "${SSH_OPTS[@]}" "prisoner@$TV_IP" || fail "ssh tunnel failed; check the passphrase"
  else
    ssh "${SSH_OPTS[@]}" "prisoner@$TV_IP" || fail "ssh tunnel failed; check the passphrase"
  fi
  nc -z -G 3 127.0.0.1 "$TUNNEL_PORT" 2>/dev/null || fail "ssh tunnel did not come up"
fi

if ! ares-setup-device --list | grep -q "^$DEVICE .*127\.0\.0\.1:$TUNNEL_PORT"; then
  [ -n "${TV_PASSPHRASE:-}" ] || fail "the webOS CLI has no '$DEVICE' device on 127.0.0.1:$TUNNEL_PORT; rerun with TV_PASSPHRASE=<passphrase from the Developer Mode app> to register it"
  ACTION=--add
  if ares-setup-device --list | grep -q "^$DEVICE "; then ACTION=--modify; fi
  ares-setup-device "$ACTION" "$DEVICE" -i "host=127.0.0.1" -i "port=$TUNNEL_PORT" -i "username=prisoner" \
    -i "privatekey=$(basename "$KEY")" -i "passphrase=$TV_PASSPHRASE"
fi

[ -d node_modules ] || npm install
npm run build
rm -f build/*.ipk
ares-package dist -o build
ares-install --device "$DEVICE" build/*.ipk
ares-launch --device "$DEVICE" "$APP_ID"
echo "deploy: launched $APP_ID on $TV_IP"
