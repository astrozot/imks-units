#!/bin/sh
# Adds the passes, settlements, lakes and localities of OpenStreetMap extracts that
# GeoNames lacks to data/terrain-names. Run from the repository root:
#
#   tools/osm-names/build.sh [geofabrik region ...]
#
# Default: the Alps and the countries of tools/trails. Shares the work folder,
# extracts and Planetiler of tools/trails/build.sh ($TERRA_TRAILS_WORK, default
# $TMPDIR/terra-trails); downloads only newer extracts. The passes of the rest
# of the world come from GeoNames (allCountries.zip). Needs Java 21+ and Python 3.
set -eu
[ $# -gt 0 ] || set -- europe/alps europe/italy europe/switzerland europe/liechtenstein europe/austria europe/norway australia-oceania/new-zealand
WORK=${TERRA_TRAILS_WORK:-${TMPDIR:-/tmp}/terra-trails}
HERE=$(cd "$(dirname "$0")" && pwd)
JAR="$WORK/bin/planetiler-0.11.1.jar"
[ -f "$JAR" ] || { echo "Planetiler is missing: run tools/trails/build.sh europe/liechtenstein once (it downloads and checks it)" >&2; exit 1; }
mkdir -p "$WORK/names" "$WORK/osm" "$WORK/tmp" "$WORK/empty"
javac -cp "$JAR" -sourcepath "$WORK/empty" -implicit:none -d "$WORK/names" "$HERE/NamesProfile.java"
ZIP="$WORK/allCountries.zip" ZIP_URL=https://download.geonames.org/export/dump/allCountries.zip
if [ -f "$ZIP" ]; then curl -fL -z "$ZIP" -o "$ZIP" "$ZIP_URL"; else curl -fL -o "$ZIP" "$ZIP_URL"; fi
FILES= LABEL=
for REGION in "$@"; do
  NAME=$(basename "$REGION") PBF="$WORK/osm/$(basename "$REGION").osm.pbf" URL="https://download.geofabrik.de/$REGION-latest.osm.pbf"
  if [ -f "$PBF" ]; then curl -fL -z "$PBF" -o "$PBF" "$URL"; else curl -fL -o "$PBF" "$URL"; fi
  want=$(curl -fsL "$URL.md5" | cut -d' ' -f1)
  got=$(md5 -q "$PBF" 2>/dev/null || md5sum "$PBF" | cut -d' ' -f1)
  [ "$want" = "$got" ] || { echo "Extract checksum mismatch (Geofabrik may be updating it: retry later)" >&2; rm -f "$PBF"; exit 1; }
  java -Xmx8g -cp "$JAR:$WORK/names" NamesProfile --osm_path="$PBF" --names="$WORK/names/$NAME.tsv" --output="$WORK/tmp/names-$NAME.mbtiles" --tmpdir="$WORK/tmp/names-$NAME" --force
  FILES="$FILES $WORK/names/$NAME.tsv" LABEL="${LABEL:+$LABEL, }$REGION"
done
# shellcheck disable=SC2086
python3 "$HERE/../terrain-osm-names.py" --geonames "$ZIP" --regions "$LABEL" data/terrain-names $FILES
