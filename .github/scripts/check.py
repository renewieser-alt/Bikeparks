"""Prüft die offiziellen Seiten aller Bikeparks und schreibt data/status.json.

Pro Park:
  1. Konfigurierte Seiten (parks.json -> urls) mit Headless-Chromium laden (auch JS-Seiten).
  2. Auf der ersten Seite relevante Unterseiten suchen (Preise, Öffnungszeiten, Strecken, Status)
     und bis zu MAX_AUTO davon zusätzlich laden.
  3. Textabbild speichern (data/snapshots/<id>.txt), Änderung per Hash erkennen.
  4. Ohne API-Key: Preis- und Datumszeilen per Regex herausziehen (Hinweise, kein Ersatz).
     Mit ANTHROPIC_API_KEY: Claude liest die Texte und liefert strukturierte Werte
     (Saison, Status, Preise, Strecken). Nur wenn sich der Text geändert hat und die letzte
     Auswertung älter als AI_MIN_DAYS ist -> Kosten bleiben klein.

Fehler werden pro Park gespeichert (mit Datum des letzten Erfolgs), nie still verschluckt.
"""
import asyncio, hashlib, json, os, re, sys, urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
SNAP = DATA / "snapshots"
MAX_AUTO = 4            # zusätzlich gefundene Unterseiten pro Park
MAX_CHARS = 25000       # Text pro Seite (für Snapshot und KI)
AI_MIN_DAYS = float(os.environ.get("AI_MIN_DAYS", "6"))
MODEL = os.environ.get("CLAUDE_MODEL") or "claude-opus-5-5"
ONLY = set(filter(None, os.environ.get("ONLY", "").split(",")))   # zum Testen: nur diese IDs
FORCE_AI = os.environ.get("FORCE_AI") == "1"

KEYWORDS = re.compile(r"preis|price|tarif|ticket|kart|öffnungs|oeffnungs|opening|zeiten|hours|horaire|orari|"
                      r"saison|season|strecke|trail|line|status|live|anlage|lift|bahn|info|prezzi|tarifs", re.I)
NOISE = re.compile(r"impressum|datenschutz|privacy|cookie|agb|jobs|karriere|newsletter|login|cart|warenkorb|"
                   r"facebook|instagram|youtube|whatsapp|mailto:|tel:|\.pdf$|\.jpg$|\.png$", re.I)
PRICE_RE = re.compile(r"(?:(?:CHF|EUR|€|Fr\.)\s*\d{1,3}(?:[.,]\d{2}|\.–|\.-)?|\d{1,3}(?:[.,]\d{2})?\s*(?:CHF|EUR|€|Fr\.))")
DATE_RE = re.compile(r"\b\d{1,2}\.\s?\d{1,2}\.(?:\s?20\d\d)?\s*(?:–|-|bis|to|au|al)\s*\d{1,2}\.\s?\d{1,2}\.(?:\s?20\d\d)?|"
                     r"\b\d{1,2}\.?\s+(?:Jan|Feb|Mär|Mar|Apr|Mai|May|Jun|Jul|Aug|Sep|Okt|Oct|Nov|Dez|Dec)[a-zä]*\.?\s+20\d\d", re.I)


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def norm(text):
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", text or "")).strip()


def hints(text):
    """Regex-Hinweise ohne KI: Zeilen mit Preisen bzw. Datumsbereichen."""
    prices, dates = [], []
    for line in text.split("\n"):
        line = line.strip()
        if 4 < len(line) < 160:
            if PRICE_RE.search(line) and line not in prices:
                prices.append(line)
            if DATE_RE.search(line) and line not in dates:
                dates.append(line)
    return {"preise": prices[:12], "daten": dates[:8]}


def fx_eur_chf():
    try:
        with urllib.request.urlopen("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", timeout=30) as r:
            m = re.search(r"currency='CHF' rate='([\d.]+)'", r.read().decode())
            return float(m.group(1)) if m else None
    except Exception as e:
        print("Wechselkurs:", e)
        return None


async def load(ctx, url):
    page = await ctx.new_page()
    try:
        resp = await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        try:
            await page.wait_for_load_state("networkidle", timeout=12000)
        except Exception:
            pass
        code = resp.status if resp else None
        text = norm(await page.evaluate("document.body ? document.body.innerText : ''"))
        links = await page.evaluate("""() => [...document.querySelectorAll('a[href]')]
            .map(a => ({u: a.href, t: (a.innerText || a.title || '').trim().slice(0, 80)}))""")
        return {"url": url, "final": page.url, "code": code, "text": text, "links": links}
    finally:
        await page.close()


def pick_links(base, links, have, folgen=None):
    """Relevante Unterseiten derselben Domain. folgen: optionales Regex pro Park ('' = keine Unterseiten)."""
    if folgen == "":
        return []
    extra = re.compile(folgen, re.I) if folgen else None
    host = urlparse(base).netloc.replace("www.", "")
    out = []
    for l in links:
        u = l["u"].split("#")[0]
        if not u.startswith("http") or u in have or u in out:
            continue
        if host not in urlparse(u).netloc or NOISE.search(u):
            continue
        if extra and not (extra.search(u) or extra.search(l["t"])):
            continue
        if KEYWORDS.search(u) or KEYWORDS.search(l["t"]):
            out.append(u)
    return out[:MAX_AUTO]


# ---------- KI-Auswertung (optional) ----------
def ai_extract(park, pages):
    from pydantic import BaseModel
    from typing import Optional, List
    import anthropic

    class Strecke(BaseModel):
        name: str
        level: Optional[str] = None
        status: Optional[str] = None

    class Auswertung(BaseModel):
        saison_von: Optional[str] = None        # YYYY-MM-DD
        saison_bis: Optional[str] = None
        saison_jahr: Optional[int] = None
        saison_text: Optional[str] = None
        status: str = "unklar"                  # offen | geschlossen | saisonpause | unklar
        status_text: Optional[str] = None
        oeffnungszeiten: Optional[str] = None
        waehrung: Optional[str] = None
        preis_erw_tag: Optional[float] = None
        preis_kind_tag: Optional[float] = None
        preis_kind_alter: Optional[str] = None
        preis_jahr: Optional[int] = None
        preis_text: Optional[str] = None
        strecken_anzahl: Optional[int] = None
        strecken: List[Strecke] = []
        news: List[str] = []
        quelle_url: Optional[str] = None
        unsicher: Optional[str] = None

    corpus = "\n\n".join(f"### SEITE {p['final']}\n{p['text'][:MAX_CHARS]}" for p in pages if p.get("text"))
    prompt = (
        f"Heute ist {now().date().isoformat()}. Unten steht der Text der offiziellen Webseiten von «{park['name']}» "
        f"({park['region']}, {park['land']}). Ziehe nur heraus, was dort tatsächlich steht, nichts ergänzen oder schätzen.\n"
        "- Saison: aktuellste bzw. nächste Bike-Saison (Daten als YYYY-MM-DD, Jahr in saison_jahr).\n"
        "- status: 'offen' nur wenn die Seite heute Bikebetrieb bestätigt; 'saisonpause' wenn ausserhalb der Saison; "
        "'geschlossen' bei Schliessung/Störung; sonst 'unklar'. status_text: kurzer Satz dazu.\n"
        "- Preise: Tageskarte Bike (Erwachsene, Kind) in Originalwährung; preis_jahr = Gültigkeitsjahr laut Seite; "
        "preis_text: kurze Zusammenfassung weiterer Tarife (Jugend, Halbtag, Saison).\n"
        "- Strecken: Name, Schwierigkeit, aktueller Status falls angegeben.\n"
        "- news: max. 3 wichtige aktuelle Hinweise (Sperrungen, Events, Neuerungen).\n"
        "- unsicher: was fehlt oder widersprüchlich ist. Alle Texte auf Deutsch, knapp.\n\n" + corpus
    )
    client = anthropic.Anthropic()
    resp = client.messages.parse(
        model=MODEL, max_tokens=16000,
        output_config={"effort": "low"},
        messages=[{"role": "user", "content": prompt}],
        output_format=Auswertung,
    )
    if resp.stop_reason == "refusal" or resp.parsed_output is None:
        raise RuntimeError(f"keine Auswertung (stop_reason={resp.stop_reason})")
    return resp.parsed_output.model_dump(), resp.usage.input_tokens, resp.usage.output_tokens


async def main():
    from playwright.async_api import async_playwright
    cfg = json.loads((DATA / "parks.json").read_text())
    sp = DATA / "status.json"
    old = json.loads(sp.read_text()) if sp.exists() else {"parks": {}}
    SNAP.mkdir(exist_ok=True)
    use_ai = bool(os.environ.get("ANTHROPIC_API_KEY"))
    status = {"geprueft": now().isoformat(), "ki": use_ai, "modell": MODEL if use_ai else None,
              "eur_chf": fx_eur_chf() or old.get("eur_chf") or cfg.get("eur_chf_fallback"),
              "parks": dict(old.get("parks", {}))}
    tokens = [0, 0]
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        ctx = await browser.new_context(locale="de-CH", user_agent=(
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 "
            "Bikeparks-Check (privat, 1x täglich)"))
        ctx_insecure = await browser.new_context(locale="de-CH", ignore_https_errors=True)
        for park in cfg["parks"]:
            pid = park["id"]
            if ONLY and pid not in ONLY:
                continue
            prev = old.get("parks", {}).get(pid, {})
            rec = {"geprueft": now().isoformat(), "seiten": [], "fehler": None}
            pages = []
            for url in park["urls"]:
                try:
                    try:
                        p = await load(ctx, url)
                    except Exception as e:
                        if "ERR_CERT" not in str(e):
                            raise
                        p = await load(ctx_insecure, url)      # abgelaufenes Zertifikat: trotzdem lesen, aber melden
                        p["warnung"] = "SSL-Zertifikat der Website ungültig (oft Zeichen für eine verwaiste Seite)"
                    ok = (p["code"] or 0) < 400 and len(p["text"]) > 200
                    pages.append(p)
                    rec["seiten"].append({"url": url, "final": p["final"], "http": p["code"], "ok": ok,
                                          "zeichen": len(p["text"]), "warnung": p.get("warnung")})
                    if p.get("warnung"):
                        rec["warnung"] = p["warnung"]
                except Exception as e:
                    rec["seiten"].append({"url": url, "http": None, "ok": False, "fehler": str(e)[:160]})
            # relevante Unterseiten automatisch dazu
            if pages:
                have = {s["url"] for s in rec["seiten"]} | {p["final"] for p in pages}
                for url in pick_links(pages[0]["final"], pages[0]["links"], have, park.get("folgen")):
                    try:
                        p = await load(ctx, url)
                        if (p["code"] or 0) < 400 and len(p["text"]) > 200 and p["final"] not in have:
                            have.add(p["final"])
                            pages.append(p)
                            rec["seiten"].append({"url": url, "final": p["final"], "http": p["code"], "ok": True,
                                                  "zeichen": len(p["text"]), "auto": True})
                    except Exception:
                        pass
            good = [p for p in pages if (p["code"] or 0) < 400 and len(p["text"]) > 200]
            rec["ok"] = bool(good)
            if not good:
                errs = [s.get("fehler") or f"HTTP {s.get('http')}" for s in rec["seiten"]]
                rec["fehler"] = "; ".join(errs)[:300] or "keine Seite"
            text = "\n\n".join(f"### {p['final']}\n{p['text'][:MAX_CHARS]}" for p in good)
            h = hashlib.sha256(text.encode()).hexdigest()[:16] if good else prev.get("hash")
            rec["hash"] = h
            rec["letzter_erfolg"] = rec["geprueft"] if good else prev.get("letzter_erfolg")
            rec["geaendert"] = prev.get("geaendert") if prev.get("hash") == h else (rec["geprueft"] if good else prev.get("geaendert"))
            rec["hinweise"] = hints(text) if good else prev.get("hinweise")
            rec["ki"] = prev.get("ki")
            if good:
                (SNAP / f"{pid}.txt").write_text(text)
            # KI nur bei Änderung und wenn letzte Auswertung alt genug
            if use_ai and good:
                last = prev.get("ki", {}) or {}
                age = (now() - datetime.fromisoformat(last["am"])) if last.get("am") else timedelta(days=999)
                if FORCE_AI or not last.get("daten") or (prev.get("hash") != h and age > timedelta(days=AI_MIN_DAYS)):
                    try:
                        daten, ti, to = ai_extract(park, good)
                        tokens[0] += ti; tokens[1] += to
                        rec["ki"] = {"am": now().isoformat(), "modell": MODEL, "daten": daten, "fehler": None}
                    except Exception as e:
                        rec["ki"] = {**last, "fehler": f"{now().date()}: {str(e)[:200]}"}
            status["parks"][pid] = rec
            print(f"{'OK ' if rec['ok'] else 'ERR'} {pid}: {len(good)} Seiten" + (f" – {rec['fehler']}" if rec["fehler"] else ""))
        await browser.close()
    status["tokens"] = {"input": tokens[0], "output": tokens[1]}
    sp.write_text(json.dumps(status, ensure_ascii=False, indent=1))
    print("Tokens:", tokens)


if __name__ == "__main__":
    asyncio.run(main())
