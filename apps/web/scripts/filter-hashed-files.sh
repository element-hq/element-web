#!/usr/bin/env bash

# Reads paths of files in a build of Element Web, relative to its root, one per line, and prints those which are
# named after their contents. A deployment can serve the files of several builds alongside each other, as they
# never clash, so that pages loaded from an earlier build can go on loading its files.
#
# These are the files in `bundles/` and `i18n/`, and Element Call's assets. Builds from before every such file
# went in `bundles/` also had them elsewhere, as `<name>.<hash>.<ext>`.
#
# Usage: (cd webapp && find . -type f | sed 's|^\./||') | filter-hashed-files.sh

set -euo pipefail

grep -E '^(bundles|i18n|widgets/element-call/assets)/|\.[0-9a-f]{7,8}\.[A-Za-z0-9]+(\.map)?$' || true
