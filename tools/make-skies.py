# Turns Poly Haven (CC0) sky panoramas into seamless cloud strips for Bus Radio.
# Usage: download the Poly Haven "Tonemapped JPG" panoramas listed in JOBS into one folder, then
#   python make-skies.py <that folder> ../media/sky [clear,cloudy,...]
# Keeps the band from the horizon up to ~45 degrees, lifts the clouds off the blue sky (alpha), and
# stores their light and shade as grey (the page recolours it for the time of day).
import sys, os
from PIL import Image, ImageFilter, ImageChops

src_dir, out_dir = sys.argv[1], sys.argv[2]
os.makedirs(out_dir, exist_ok=True)
H_OUT = 900
JOBS = {
    'clear':    'kloofendal_43d_clear_puresky',
    'cloudy':   'kloofendal_48d_partly_cloudy_puresky',
    'rain':     'sunflowers_puresky',
    'overcast': 'kloofendal_overcast_puresky',
    'drizzle':  'overcast_soil_puresky',
    'storm':    'mud_road_puresky',
    'fog':      'kloofendal_misty_morning_puresky',
    'snow':     'snow_field_puresky',
}
Image.MAX_IMAGE_PIXELS = None
only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
for name, pid in JOBS.items():
    if only and name not in only: continue
    im = Image.open(os.path.join(src_dir, pid + '.jpg')).convert('RGB')
    w, h = im.size
    band = im.crop((0, int(h * 0.25), w, int(h * 0.5)))          # 45 degrees up to the horizon
    W_OUT = round(band.width * H_OUT / band.height)
    band = band.resize((W_OUT, H_OUT), Image.LANCZOS)
    r, g, b = band.split()
    # blueness: clear sky is strongly blue, cloud is close to grey
    blue = ImageChops.subtract(b, r)                              # B - R, clipped at 0
    # alpha: 255 for grey cloud, 0 for clear blue sky, a soft ramp between
    alpha = blue.point(lambda v: 255 if v < 18 else 0 if v > 80 else int(255 * (1 - (v - 18) / 62) ** 1.4))
    alpha = alpha.filter(ImageFilter.GaussianBlur(1.2))
    lum = band.convert('L')
    # stretch the cloud brightness to the full range (using only cloudy pixels)
    hist_src = Image.composite(lum, Image.new('L', lum.size, 0), alpha.point(lambda v: 255 if v > 128 else 0))
    hist = hist_src.histogram(); total = sum(hist[1:]) or 1
    acc, lo, hi = 0, 0, 255
    for i in range(1, 256):
        acc += hist[i]
        if acc < total * 0.02: lo = i
        if acc < total * 0.995: hi = i
    span = max(1, hi - lo)
    lum = lum.point(lambda v: max(0, min(255, int((v - lo) * 255 / span))))
    out = Image.merge('RGBA', (lum, lum, lum, alpha))
    path = os.path.join(out_dir, f'{name}.webp')
    out.save(path, 'WEBP', quality=82, method=6)
    cover = sum(1 for v in alpha.resize((200, 25)).getdata() if v > 128) / 5000
    print(f'{name:9s} {pid:40s} {W_OUT}x{H_OUT}  {os.path.getsize(path)//1024} KB  cloud cover {cover:.0%}')
