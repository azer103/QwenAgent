# Repère les photos de nu dans un dossier, sur ce PC et sans la carte graphique. Piloté par photos.js : une ligne JSON par ordre, une par réponse.
# python photos.py <model.safetensors> ; ordres : {"f":"analyse","dossier","connus":{chemin:[date,taille]}}, {"f":"arrete"}, {"f":"image","id","p","t"}
import base64, ctypes, io, json, os, shutil, sys, threading
from concurrent.futures import ThreadPoolExecutor

TYPES = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
RESERVE = 10 * 2**30  # iCloud télécharge chaque photo au moment où on la lit : on s'arrête avant de remplir le disque
verrou, stop = threading.Lock(), threading.Event()

def envoie(**o):
    with verrou: sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()

def ouvre(p, cote):
    im = Image.open(p); im.draft("RGB", (cote, cote)); im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"): x = im.getexif(); im = im.convert("RGBA"); fond = Image.new("RGBA", im.size, "white"); fond.alpha_composite(im); im = fond; im.info["exif"] = x.tobytes()
    return im.convert("RGB")

def carres(p):
    """Deux carrés, un à chaque bout de la photo : au centre seulement, le bas d'une photo en hauteur ne serait pas vu."""
    im = ouvre(p, 768); l, h = im.size; c = min(l, h)
    e = im.getexif(); quand = e.get_ifd(0x8769).get(36867) or e.get(306)  # date de prise de vue : celle du fichier peut être celle du téléchargement
    return str(quand or ""), [im.resize((384, 384), Image.BICUBIC, box=b) for b in ((0, 0, c, c), (l - c, h - c, l, h))]

def note(ims):
    x = torch.stack([torch.from_numpy(np.asarray(i, dtype="float32") / 127.5 - 1).permute(2, 0, 1) for i in ims])
    with torch.inference_mode(): return modele(x).softmax(-1)[:, 0].tolist()  # 0 : NSFW

def analyse(dossier, connus):
    l = []
    for d, _, fs in os.walk(dossier):
        for f in fs:
            if os.path.splitext(f)[1].lower() in TYPES:
                p = os.path.join(d, f)
                try: s = os.stat(p); l.append((s.st_mtime_ns // 10**6, s.st_size, p))
                except OSError: pass
    l.sort(reverse=True); reste = [x for x in l if connus.get(x[2]) != [x[0], x[1]]]
    envoie(t="debut", total=len(l), n=len(l) - len(reste), la=[x[2] for x in l])
    def lit(x):
        try: return carres(x[2])
        except Exception: return None  # abîmée, ou pas encore descendue d'iCloud
    with ThreadPoolExecutor(3) as ex:
        for i in range(0, len(reste), 12):
            if stop.is_set(): break
            if shutil.disk_usage(dossier).free < RESERVE: return envoie(t="fin", erreur="Il reste moins de 10 Go sur le disque. Libère de la place, puis relance : je reprendrai où j'en étais.")
            lot = reste[i:i + 12]; ims = list(ex.map(lit, lot)); bons = [im[1] for im in ims if im]
            n = iter(note([c for im in bons for c in im]) if bons else [])
            envoie(t="notes", l=[[p, m, s, round(max(next(n), next(n)), 3) if im else None, im[0] if im else ""] for (m, s, p), im in zip(lot, ims)])
    envoie(t="fin", arret=stop.is_set())

def image(id, p, t):
    try:
        im = ouvre(p, t); im.thumbnail((t, t)); b = io.BytesIO(); im.save(b, "JPEG", quality=85); envoie(t="image", id=id, d=base64.b64encode(b.getvalue()).decode())
    except Exception as e: envoie(t="image", id=id, erreur=str(e))

def ordre():
    global fil
    vues = ThreadPoolExecutor(3)
    for ligne in sys.stdin.buffer:
        o = json.loads(ligne)
        if o["f"] == "arrete": stop.set()
        elif o["f"] == "image": vues.submit(image, o["id"], o["p"], o["t"])
        elif o["f"] == "analyse":
            if fil: stop.set(); fil.join()
            stop.clear(); fil = threading.Thread(target=protege, args=(o["dossier"], o["connus"]), daemon=True); fil.start()
    os._exit(0)  # QwenAgent s'est fermé

def protege(*a):
    try: analyse(*a)
    except Exception as e: envoie(t="fin", erreur=f"L'analyse s'est arrêtée : {e}")

if __name__ == "__main__":
    fil = None
    try:
        if os.name == "nt": ctypes.windll.kernel32.SetPriorityClass(ctypes.c_void_p(-1), 0x4000)  # sous la normale : le PC reste fluide
        import numpy as np, torch, timm, pillow_heif
        from PIL import Image, ImageOps
        from safetensors.torch import load_file
        pillow_heif.register_heif_opener(); torch.set_num_threads(4)
        modele = timm.create_model("vit_tiny_patch16_384", num_classes=2); modele.load_state_dict(load_file(sys.argv[1])); modele.eval()
    except Exception as e: envoie(t="fin", erreur=f"Il manque quelque chose pour analyser : {e}"); sys.exit(1)
    ordre()
