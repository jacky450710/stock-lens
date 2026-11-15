#!/bin/sh
set -eu
# Install this folder once in /volume1/docker/stock-lens-pages. No collector/data mounts.
DEPLOY_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
[ -f "$DEPLOY_ROOT/deploy.env" ] || { echo 'MISSING_DEPLOY_ENV: copy deploy.env.example to deploy.env'; exit 1; }
chmod 600 "$DEPLOY_ROOT/deploy.env"
mkdir -p "$DEPLOY_ROOT/logs" "$DEPLOY_ROOT/state"
DOCKER=/usr/local/bin/docker
[ -x "$DOCKER" ] || DOCKER=docker
if "$DOCKER" inspect -f '{{.State.Running}}' stock-lens-pages-publisher 2>/dev/null | head -n 1 | grep -q '^true$'; then
 echo 'ALREADY_RUNNING: another Pages deployment is active'; exit 0
fi
# Docker's unique name is the cross-process lock; --rm releases it on exit.
exec "$DOCKER" run --rm --name stock-lens-pages-publisher \
 --env-file "$DEPLOY_ROOT/deploy.env" \
 -v "$DEPLOY_ROOT:/deploy" -w /deploy node:22-bookworm \
 sh -c 'umask 077; printf "#!/bin/sh\ncase \"\$1\" in *Username*) echo x-access-token;; *) printf %s \"\$GITHUB_READ_TOKEN\";; esac\n" > /tmp/stock-lens-git-askpass; chmod 700 /tmp/stock-lens-git-askpass; export GIT_ASKPASS=/tmp/stock-lens-git-askpass GIT_TERMINAL_PROMPT=0; if [ ! -d /deploy/repo/.git ]; then git clone --branch deploy/pages --single-branch https://github.com/jacky450710/stock-lens.git /deploy/repo; fi; exec node /deploy/repo/cloudflare-pages/deploy.mjs'
