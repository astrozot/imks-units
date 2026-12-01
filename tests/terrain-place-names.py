"""The supplemental catalog selects real point features and preserves coordinates."""
import importlib.util
import json
from pathlib import Path
import tempfile
import zipfile
import gzip

spec = importlib.util.spec_from_file_location('terrain_places', Path(__file__).resolve().parents[1] / 'tools/terrain-place-names.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    rows = []
    cases = [('P', 'PPL'), ('A', 'ADM3'), ('P', 'PPLQ'), ('P', 'PPLH'), ('P', 'PPLS'), ('H', 'LK'), ('H', 'STM'), ('H', 'SEA'), ('S', 'HUT'), ('S', 'HTL')]
    for ident, (feature_class, code) in enumerate(cases, 1):
        rows.append('\t'.join([str(ident), code, code, '', '45.88577', '10.84117', feature_class, code, 'IT', '', '', '', '', '', '0', '', '0', 'Europe/Rome', '2026-01-01']))
    source = tmp / 'source.zip'
    with zipfile.ZipFile(source, 'w') as archive:
        archive.writestr('points.txt', '\n'.join(rows))
    module.build(source, tmp / 'names')
    for group, expected in [('settlements', ['PPL']), ('water', ['LK', 'STM', 'SEA']), ('cabins', ['HUT'])]:
        records = json.loads(gzip.decompress((tmp / 'names' / group / '27-38.json.gz').read_bytes()))
        assert [r[5] for r in records] == expected
        assert all(r[2:4] == [45.88577, 10.84117] and r[4] is None for r in records)
print('Settlement classification, water/cabin selection and source coordinate checks passed')
