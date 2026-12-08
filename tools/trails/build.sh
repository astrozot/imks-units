#!/bin/sh
# Builds Terra's trail cells (signed hiking routes, difficulty) from a Geofabrik
# OpenStreetMap extract. Run from the repository root:
#
#   tools/trails/build.sh [geofabrik region ...]
#
# Default regions: Italy, Switzerland, Liechtenstein, Austria, Norway, New
# Zealand (the areas of the official networks in official.mjs). Each
# extract is read on its own; package.mjs merges them (ways crossing a border
# are kept once). Official networks (official.mjs; TERRA_TRAILS_OFFICIAL, default
# all sources, "none" to skip) give OSM ways their official grade.
#
# Needs Java 21+, Node 22+ and unzip. Work files (extract, Planetiler, tiles) go to
# $TERRA_TRAILS_WORK (default: $TMPDIR/terra-trails), outside the repository.
# The result, ready for workers/trails-static, is in $TERRA_TRAILS_WORK/public.
set -eu
[ $# -gt 0 ] || set -- europe/italy europe/switzerland europe/liechtenstein europe/austria europe/norway australia-oceania/new-zealand
WORK=${TERRA_TRAILS_WORK:-${TMPDIR:-/tmp}/terra-trails}
PLANETILER=0.11.1
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$WORK/bin" "$WORK/classes" "$WORK/osm" "$WORK/tmp" "$WORK/empty"

# Planetiler, checked against the release's published SHA-256.
JAR="$WORK/bin/planetiler-$PLANETILER.jar"
if [ ! -f "$JAR" ]; then
  curl -fL -o "$JAR.part" "https://github.com/onthegomap/planetiler/releases/download/v$PLANETILER/planetiler.jar"
  want=$(curl -fsL "https://github.com/onthegomap/planetiler/releases/download/v$PLANETILER/planetiler.jar.sha256" | cut -d' ' -f1)
  got=$(shasum -a 256 "$JAR.part" | cut -d' ' -f1)
  [ "$want" = "$got" ] || { echo "Planetiler checksum mismatch" >&2; rm -f "$JAR.part"; exit 1; }
  mv "$JAR.part" "$JAR"
fi

# Official networks, matched to OSM ways by TrailsProfile.
OFFICIAL_ARG=
if [ "${TERRA_TRAILS_OFFICIAL:-}" != none ]; then
  # shellcheck disable=SC2086
  node "$HERE/official.mjs" "$WORK" ${TERRA_TRAILS_OFFICIAL:-}
  OFFICIAL_ARG="--official=$WORK/official.lines"
fi

# -sourcepath: the jar bundles its sources; compile against its classes only.
javac -cp "$JAR" -sourcepath "$WORK/empty" -implicit:none -d "$WORK/classes" "$HERE/TrailsProfile.java"

WAYS= LABEL=
for REGION in "$@"; do
  NAME=$(basename "$REGION")
  # The extract, refreshed when Geofabrik has a newer one, checked against its MD5.
  PBF="$WORK/osm/$NAME.osm.pbf"
  URL="https://download.geofabrik.de/$REGION-latest.osm.pbf"
  if [ -f "$PBF" ]; then curl -fL -z "$PBF" -o "$PBF" "$URL"; else curl -fL -o "$PBF" "$URL"; fi
  want=$(curl -fsL "$URL.md5" | cut -d' ' -f1)
  got=$(md5 -q "$PBF" 2>/dev/null || md5sum "$PBF" | cut -d' ' -f1)
  [ "$want" = "$got" ] || { echo "Extract checksum mismatch (Geofabrik may be updating it: retry later)" >&2; rm -f "$PBF"; exit 1; }
  DATE=$(date -u -r "$PBF" +%Y-%m-%d 2>/dev/null || date -u +%Y-%m-%d)
  java -Xmx8g -cp "$JAR:$WORK/classes" TrailsProfile --osm_path="$PBF" --ways="$WORK/$NAME.ways" --huts="$WORK/$NAME.huts" $OFFICIAL_ARG \
    --output="$WORK/tmp/unused.mbtiles" --tmpdir="$WORK/tmp" --force
  WAYS="$WAYS $WORK/$NAME.ways" LABEL="${LABEL:+$LABEL, }$REGION $DATE"
done
# shellcheck disable=SC2086
node "$HERE/package.mjs" ${OFFICIAL_ARG:+--official=$WORK/official.json} $WAYS "$WORK/public" "geofabrik $LABEL"
echo "Ready to publish: $WORK/public (see workers/trails-static/README.md)"
