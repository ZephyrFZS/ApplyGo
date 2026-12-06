"""Package the frozen production directory only; no build, install, publish or user data."""
from pathlib import Path
import hashlib,json,struct,zipfile
ROOT=Path(__file__).resolve().parents[1]
prod=ROOT/'outputs/ApplyGo-extension';dist=ROOT/'dist';kit=ROOT/'outputs/ApplyGo-store-kit'
readjson=lambda p:json.loads(p.read_text())
m=readjson(prod/'manifest.json');version=m['version']
assert version==readjson(ROOT/'package.json')['version']==readjson(ROOT/'public/manifest.json')['version']==readjson(ROOT/'package-lock.json')['version']
assert m['permissions']==['activeTab','scripting','storage'] and not m.get('host_permissions')
assert m['optional_host_permissions']==['https://*/*']
assert not m.get('update_url') and not m.get('externally_connectable')
def inventory(base):
 out={}
 for p in sorted(base.rglob('*')):
  assert not p.is_symlink(),p
  if p.is_file():out[p.relative_to(base).as_posix()]=hashlib.sha256(p.read_bytes()).hexdigest()
 return out
files=inventory(prod);assert files==inventory(dist)
assert 'Copyright (c) 2026 ApplyKit contributors' in (prod/'LICENSE').read_text()
assert 'ApplyGo is derived from ApplyKit' in (prod/'THIRD_PARTY_NOTICES.md').read_text()
assert (prod/'LICENSE').read_bytes()==(ROOT/'LICENSE').read_bytes()
assert (prod/'THIRD_PARTY_NOTICES.md').read_bytes()==(ROOT/'THIRD_PARTY_NOTICES.md').read_bytes()
for f in files:
 assert not set(Path(f).parts)&{'.git','.test-dist','fixtures','evidence','node_modules','__MACOSX'},f
 assert not f.endswith(('.map','.zip','.env','.log')) and not Path(f).name.startswith('.'),f
for p in prod.glob('*.html'):
 import re
 assert not re.search(r'<script[^>]+src=[\"\']https?://',p.read_text(),re.I),p
smoke=readjson(kit/'production-smoke.json');assert smoke['version']==version
assert smoke['checks']['pageErrors']==[] and smoke['checks']['outboundHttpRequests']==[]
def pngsize(p):
 b=p.read_bytes();assert b[:8]==b'\x89PNG\r\n\x1a\n';return struct.unpack('>II',b[16:24])
assert pngsize(kit/'icon-128.png')==(128,128)
shots=sorted((kit/'screenshots').glob('*.png'));assert len(shots)>=1
assert all(pngsize(p)==(1280,800) for p in shots)
archive=ROOT/f'outputs/ApplyGo-extension-{version}.zip'
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9)as z:
 for f in files:z.write(prod/f,f)
with zipfile.ZipFile(archive)as z:
 assert set(z.namelist())==set(files) and z.testzip()is None
 assert all(hashlib.sha256(z.read(f)).hexdigest()==h for f,h in files.items())
 assert json.loads(z.read('manifest.json'))==m
report={'date':'2026-12-03','version':version,'status':'LOCAL_RELEASE_ASSETS_READY_PUBLISHER_INPUTS_REQUIRED','productionDirectory':'outputs/ApplyGo-extension','zip':archive.relative_to(ROOT).as_posix(),'zipSha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'zipBytes':archive.stat().st_size,'fileCount':len(files),'manifestPermissions':m['permissions'],'optionalHostPermissions':m['optional_host_permissions'],'productionEqualsDist':True,'archiveExactlyEqualsProduction':True,'licensesPreserved':True,'sourceMapsOrFixturesBundled':False,'screenshots':[p.relative_to(kit).as_posix()for p in shots],'productionSmoke':smoke,'fileSha256':files,'publisherRequired':['Provide publisher-controlled public HTTPS privacy-policy URL and support contact','Complete developer account verification, any required fee/agreement and applicable distribution declarations','Review store data disclosures against the actual dashboard, choose audience/regions and submit'],'notClaimed':['Chrome store approval or legal compliance certification','All-web support or zero-manual/submission-ready forms','Fresh all-empty three-site full test for this release'],'productCodeChanged':False,'realBrowserOrResumeChanged':False,'modelCalls':0,'submittedToStore':False}
(kit/'release-check.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
(kit/'SHA256SUMS.txt').write_text(f"{report['zipSha256']}  {archive.name}\n")
print(json.dumps({k:report[k]for k in ['status','version','zip','zipSha256','fileCount','zipBytes']},ensure_ascii=False))
