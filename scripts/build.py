"""Build the universal device archive on any host with a Playdate SDK and ARM GCC."""
from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
tools = root / '.tools'
sdk = Path(os.environ.get('PLAYDATE_SDK_PATH', tools/'sdk-current')).resolve()
font_sdk = Path(os.environ.get('PLAYDATE_FONT_SDK', tools/'sdk')).resolve()
mono = Path(os.environ.get('MONO', tools/'mono/src')).resolve()
api = sdk/'C_API'
exe = '.exe' if os.name == 'nt' else ''
gcc = 'arm-none-eabi-gcc'+exe
compiler = os.environ.get('ARM_GCC') or shutil.which(gcc) or tools/'arm/bin'/gcc
out = root/'dist/portable'
out.mkdir(exist_ok=True, parents=True)
source = root/'playdate/Source'
with tempfile.TemporaryDirectory() as tmp:
    stage = Path(tmp)/'Source'
    stage.mkdir()
    for file in ['alerts.lua','composer.lua','main.lua','network.lua','pairing.lua','ui.lua','pdxinfo']:
        shutil.copyfile(source/file,stage/file)
    (stage/'system').mkdir()
    for file in ['card.png','icon.png','launchImage.png']:
        shutil.copyfile(source/'system'/file,stage/'system'/file)
    for suffix in ['.fnt','-table-22-22.png']:
        file='Roobert-11-Medium'+suffix
        shutil.copyfile(font_sdk/'Resources/Fonts/Roobert'/file,stage/file)
    flags=['-O2','-DTARGET_EXTENSION=1','-I'+str(api),'-I'+str(mono),root/'playdate/crypto.c',
           root/'playdate/audio.c',mono/'monocypher.c',api/'buildsupport/setup.c']
    subprocess.run([compiler,'-DTARGET_PLAYDATE=1','-mthumb','-mcpu=cortex-m7','-mfloat-abi=hard',
      '-mfpu=fpv5-sp-d16','-D__FPU_USED=1','-mword-relocations','-ffunction-sections','-fdata-sections',
      *flags,'-nostartfiles','-T'+str(api/'buildsupport/link_map.ld'),'-Wl,--gc-sections,--emit-relocs',
      '-o',stage/'pdex.elf'],check=True)
    pdx=Path(tmp)/'Crankdex.pdx'
    subprocess.run([sdk/'bin'/('pdc'+exe),'-sdkpath',sdk,'-s',stage,pdx],check=True)
    with zipfile.ZipFile(out/'Crankdex.zip','w',zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(pdx.rglob('*')):
            if file.is_file() and file.suffix in {'.pdz','.pft','.bin','.pdi',''}:
                archive.write(file,file.relative_to(tmp).as_posix())
shutil.copyfile(mono.parent/'LICENCE.md',out/'Monocypher.txt')
print(out/'Crankdex.zip')
