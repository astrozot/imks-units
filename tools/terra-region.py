#!/usr/bin/env python3
"""Prepare paired regional archives; external binaries own all downloads/builds."""
import argparse
import math
from pathlib import Path
import shutil
import subprocess


def bbox(value):
    try:
        west, south, east, north = map(float, value.split(','))
    except ValueError:
        raise argparse.ArgumentTypeError('Expected west,south,east,north')
    if not all(map(math.isfinite, (west, south, east, north))) or not (-180 <= west < east <= 180 and -80 <= south < north <= 80):
        raise argparse.ArgumentTypeError('Bounds must be ordered, within ±180° longitude and ±80° latitude, without crossing the antimeridian')
    return west, south, east, north


def commands(args):
    west, south, east, north = args.bbox
    # Contours need neighbouring DEM tiles. At source z12, 0.2° covers at least
    # two tile widths in longitude and more in latitude, away from the poles.
    padded = (max(-180, west - .2), max(-85, south - .2), min(180, east + .2), min(85, north + .2))
    vector = args.output / 'map.pmtiles'
    dem = args.output / 'elevation.pmtiles'
    return [
        [args.planetiler, f'--osm-path={args.osm.resolve()}', f'--output={vector.resolve()}', '--download', '--maxzoom=14', '--bounds=' + ','.join(map(str, args.bbox))],
        [args.pmtiles, 'extract', 'https://download.mapterhorn.com/planet.pmtiles', str(dem.resolve()), '--bbox=' + ','.join(map(str, padded))],
    ]


def main():
    parser = argparse.ArgumentParser(description='Build Terra vector and Terrarium elevation PMTiles for one region. Requires Planetiler and the PMTiles CLI.')
    parser.add_argument('--osm', type=Path, required=True, help='Local Geofabrik .osm.pbf extract covering the region')
    parser.add_argument('--bbox', type=bbox, required=True, help='west,south,east,north (use --bbox=-… for negative first values)')
    parser.add_argument('--output', type=Path, required=True, help='New or empty destination directory')
    parser.add_argument('--planetiler', default='planetiler', help='Planetiler executable path')
    parser.add_argument('--pmtiles', default='pmtiles', help='PMTiles CLI executable path')
    parser.add_argument('--dry-run', action='store_true', help='Print commands without downloading or building')
    args = parser.parse_args()
    if not args.osm.is_file():
        parser.error('The OSM extract does not exist')
    if any((args.output / name).exists() for name in ['map.pmtiles', 'elevation.pmtiles']):
        parser.error('Destination already contains archives; choose a different directory')
    if args.dry_run:
        import shlex
        for command in commands(args):
            print(shlex.join(command))
        return
    for attribute in ['planetiler', 'pmtiles']:
        binary = getattr(args, attribute)
        executable = shutil.which(binary)
        if not executable:
            parser.error(f'Executable not found: {binary}')
        setattr(args, attribute, str(Path(executable).resolve()))
    args.output.mkdir(parents=True, exist_ok=True)
    for command in commands(args):
        subprocess.run(command, check=True, cwd=args.output.resolve())
    print(f'Import map.pmtiles and elevation.pmtiles from {args.output} in Terra → Offline maps.')


if __name__ == '__main__':
    main()
