#!/bin/sh
set -e
# Ensure the content directory is writable by the nextjs user (UID 1001).
# Supports running directly as non-root (--user 1001:1001) when permissions
# are already set, or starting as root to fix bind-mount permissions once.

if [ "$(id -u)" != "0" ]; then
  exec node server.js
fi

# Fix ownership only when nextjs cannot write to /app/content yet (avoid
# traversing symlinks or running chown unnecessarily on every startup).
if [ -d /app/content ] && ! su-exec nextjs:nodejs test -w /app/content; then
  chown -hR nextjs:nodejs /app/content 2>/dev/null || true
fi

if [ -n "$CACHE_DIR" ]; then
  # Collapse repeated slashes and drop trailing slashes before matching.
  NORM_CACHE_DIR=$(printf '%s' "$CACHE_DIR" | sed -e 's://*:/:g' -e 's:/*$::')
  [ -z "$NORM_CACHE_DIR" ] && NORM_CACHE_DIR="/"
  CACHE_SAFE=0
  case "$NORM_CACHE_DIR" in
    /*)
      case "$NORM_CACHE_DIR" in
        */../*|*/..)
          echo "Refusing unsafe CACHE_DIR: $CACHE_DIR" >&2
          unset CACHE_DIR
          ;;
        /app/cache|/app/cache/*)
          CACHE_SAFE=1
          ;;
        /|/app|/app/*|/bin|/bin/*|/dev|/dev/*|/etc|/etc/*|/lib|/lib/*|/proc|/proc/*|/root|/root/*|/sbin|/sbin/*|/sys|/sys/*|/tmp|/usr|/usr/*|/var/run|/var/run/*)
          echo "Refusing unsafe CACHE_DIR: $CACHE_DIR" >&2
          unset CACHE_DIR
          ;;
        *)
          CACHE_SAFE=1
          ;;
      esac
      ;;
    *)
      echo "Refusing relative CACHE_DIR: $CACHE_DIR" >&2
      unset CACHE_DIR
      ;;
  esac
  if [ "$CACHE_SAFE" = "1" ]; then
    CACHE_DIR="$NORM_CACHE_DIR"
    export CACHE_DIR
    mkdir -p "$CACHE_DIR" 2>/dev/null || true
    if [ -d "$CACHE_DIR" ] && ! su-exec nextjs:nodejs test -w "$CACHE_DIR"; then
      chown -hR nextjs:nodejs "$CACHE_DIR" 2>/dev/null || true
    fi
  fi
fi

# Drop UID and GID privileges and run the app as nextjs:nodejs
exec su-exec nextjs:nodejs node server.js
