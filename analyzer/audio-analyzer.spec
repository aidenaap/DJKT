# PyInstaller build: one folder (starts faster than one-file, and keeps the LGPL libsndfile/libsoxr DLLs replaceable).
# Run from analyzer/: pyinstaller audio-analyzer.spec --noconfirm

from PyInstaller.utils.hooks import collect_data_files, copy_metadata

# dist-info folders carry each package's license text (see THIRD_PARTY_NOTICES.md).
LICENSED = ['librosa', 'numpy', 'scipy', 'numba', 'llvmlite', 'soundfile', 'soxr', 'lazy_loader', 'pooch', 'joblib',
            'decorator', 'msgpack', 'cffi', 'pycparser', 'platformdirs', 'requests', 'packaging', 'typing_extensions',
            'certifi', 'charset_normalizer', 'urllib3', 'idna', 'threadpoolctl']

a = Analysis(
    ['main.py'],
    datas=collect_data_files('librosa') + [d for name in LICENSED for d in copy_metadata(name)],
    # Only the parts of librosa's dependencies the analyzer never imports.
    excludes=['matplotlib', 'tkinter', 'IPython', 'pytest', 'sklearn'],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='audio-analyzer', console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name='audio-analyzer', upx=False)
