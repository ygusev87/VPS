"""Full-canvas LANCZOS resize and WebP90 only; default verifies exact bytes."""
from pathlib import Path
from PIL import Image
from io import BytesIO
import argparse,hashlib,json
p=argparse.ArgumentParser();p.add_argument('--write',action='store_true');args=p.parse_args()
base=Path(__file__).resolve().parent;root=next(p for p in base.parents if (p/'package.json').is_file())
im=Image.open(base/'source.png').convert('RGBA');w=1024;h=round(w*im.height/im.width)
buf=BytesIO();im.resize((w,h),Image.Resampling.LANCZOS).save(buf,'WEBP',quality=90,alpha_quality=100,method=6);data=buf.getvalue()
out=root/'public/textures/kit/factory/factory-floor-rail-scuffs-a.webp'
if args.write:out.write_bytes(data)
assert out.read_bytes()==data
a=Image.open(out).getchannel('A');hist=a.histogram()
r={'size':[w,h],'sourceSize':list(im.size),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'sourceSha256':hashlib.sha256((base/'source.png').read_bytes()).hexdigest(),'bboxAlpha115':a.point(lambda v:255 if v>=115 else 0).getbbox(),'alphaNonzeroFraction':1-hist[0]/(w*h),'alpha115Fraction':sum(hist[115:])/(w*h),'borderMaxAlpha':[a.crop(r).getextrema()[1] for r in [(0,0,w,1),(w-1,0,w,h),(0,h-1,w,h),(0,0,1,h)]]}
print(json.dumps(r,indent=2))
