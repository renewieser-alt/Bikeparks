"""Tests für die Abfrage der Skikarte. Aufruf: python3 -m unittest discover tests"""
import contextlib, http.client, io, json, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
import ski, ski_plan

MS = ("<h1>Schneebericht Test</h1><p>Saison Start:</p><p>12.12.2026</p><p>Anlagen (heute offen/total)</p><p>15/16</p>"
      "<p>Pisten (heute offen/total)</p><p>18 / 44 km</p><p>Letzte Aktualisierung: 27.12.2026, 08:40</p>")
SH = "<h1>Schneelage Test</h1><p>Geöffnete Lifte:</p><p>3/5</p><p>Geöffnete Pisten:</p><p>7/9 km</p>"
ALT = {"lifte_offen": 9, "gemeldet": "2026-12-26T08:00"}


def pruefe(quellen, seiten, alt=ALT):
    """Prüft ein Gebiet, seiten: Quelle -> HTML oder Ausnahme"""
    def laden(url):
        s = seiten["ms" if "myswitzerland" in url else "sh"]
        if isinstance(s, Exception):
            raise s
        return s
    with mock.patch.object(ski, "laden", laden):
        return ski.pruefe({"id": "x", "quellen": quellen}, alt)


class Lesen(unittest.TestCase):
    def test_werte(self):
        d = ski.lies_ms(ski.text(MS))
        self.assertEqual((d["lifte_offen"], d["lifte"], d["km_offen"], d["km"], d["gemeldet"]), (15, 16, 18, 44, "2026-12-27T08:40"))
        d = ski.lies_sh(ski.text(SH))
        self.assertEqual((d["lifte_offen"], d["km"]), (3, 9))

    def test_umbenannte_felder_sind_ein_fehler_und_werte_bleiben(self):
        for q, seite in (("ms:1", MS.replace("Anlagen (", "Lifte (").replace("Pisten (", "Abfahrten (")), ("sh:x", SH.replace("Geöffnete", "Offene"))):
            with self.subTest(q):
                d = pruefe([q], {q[:2]: seite})
                self.assertEqual(d["lifte_offen"], 9)
                self.assertIn("fehler", d)

    def test_ein_umbenanntes_feld_ist_auch_ein_fehler(self):
        self.assertIn("fehler", pruefe(["ms:1"], {"ms": MS.replace("Anlagen (", "Lifte (")}))

    def test_gebiet_ohne_pistenangabe_ist_kein_fehler(self):
        seite = MS.replace("<p>Pisten (heute offen/total)</p><p>18 / 44 km</p>", "")      # z.B. Braunwald
        self.assertEqual(pruefe(["ms:1"], {"ms": seite})["lifte_offen"], 15)

    def test_gebiet_ohne_aktuelle_daten_ist_kein_fehler(self):
        d = pruefe(["ms:1"], {"ms": "<h1>Schneebericht Test</h1><p>Es sind keine aktuellen Daten vorhanden</p>"})
        self.assertTrue(d["keine_daten"])
        self.assertNotIn("fehler", d)

    def test_nach_betriebsschluss_bleiben_die_lifte_der_tagesmeldung(self):
        def lifte(zeit, vorher, km="18"):
            seite = MS.replace("15/16", "0/16").replace("08:40", zeit).replace("18 / 44", km + " / 44")
            return pruefe(["ms:1"], {"ms": seite}, {"lifte_offen": vorher})["lifte_offen"]
        self.assertEqual(lifte("16:45", 9), 9)
        self.assertEqual(lifte("04:02", 9), 9)       # am nächsten Morgen vor Betriebsbeginn
        self.assertEqual(lifte("08:40", 9), 0)       # tagsüber heisst 0 wirklich zu, z.B. bei Sturm
        self.assertEqual(lifte("16:45", 0), 0)       # war schon tagsüber zu
        self.assertEqual(lifte("16:45", 9, km="0"), 0)

    def test_schliessung_im_lauf_des_tages_behaelt_die_offene_meldung(self):
        def lauf(alt, zeit, lifte="0/16", tag="27.12.2026"):
            return pruefe(["ms:1"], {"ms": MS.replace("15/16", lifte).replace("27.12.2026, 08:40", f"{tag}, {zeit}")}, alt)
        morgen = lauf({}, "08:40", "15/16")
        self.assertNotIn("vorhin", morgen)
        zu = lauf(morgen, "14:47")
        self.assertEqual(zu["lifte_offen"], 0)
        self.assertEqual(zu["vorhin"], {"lifte_offen": 15, "km_offen": 18, "gemeldet": "2026-12-27T08:40", "zu": "2026-12-27T14:47"})
        self.assertEqual(lauf(zu, "15:30")["vorhin"], zu["vorhin"])              # bleibt bei weiteren Läufen
        self.assertNotIn("vorhin", lauf(zu, "15:45", "3/16"))                    # wieder offen
        self.assertNotIn("vorhin", lauf(zu, "08:40", tag="28.12.2026"))          # am nächsten Tag wirklich zu
        nacht = lauf(zu, "04:01", tag="28.12.2026")
        self.assertEqual(nacht["vorhin"], zu["vorhin"])                          # nachts 0 Lifte ist keine neue Information
        self.assertNotIn("vorhin", lauf(nacht, "08:40", tag="28.12.2026"))
        self.assertNotIn("vorhin", lauf(nacht, "08:40", "15/16", tag="28.12.2026"))
        self.assertNotIn("vorhin", lauf(lauf({}, "04:01", "15/16"), "08:40"))    # nachts gemeldet = Stand vom Vortag
        self.assertNotIn("vorhin", lauf(lauf(morgen, "07:30", tag="28.12.2026"), "08:40", tag="28.12.2026"))

    def test_unerwarteter_fehler_betrifft_nur_diese_quelle(self):
        d = pruefe(["ms:1", "sh:x"], {"ms": AttributeError("kaputt"), "sh": SH})
        self.assertEqual(d["lifte_offen"], 3)


    def test_talabfahrten(self):
        d = ski.lies_ms(ski.text(MS + "<p>Talabfahrten (heute offen / total)</p><p>0/2</p>"))
        self.assertEqual((d["talabfahrt_offen"], d["talabfahrten"]), (0, 2))
        self.assertNotIn("talabfahrt_offen", ski.lies_ms(ski.text(MS)))
        self.assertNotIn("talabfahrt_offen", ski.lies_ms(ski.text(MS + "<p>Talabfahrten (heute offen / total)</p><p>0/0</p>")))
        for wert, soll in (("geöffnet", 1), ("geschlossen", 0), ("k.A.", None)):
            self.assertEqual(ski.lies_sh(ski.text(SH + f"<p>Talabfahrt:</p><p>{wert}</p>"))["talabfahrt_offen"], soll)


class Anlaesse(unittest.TestCase):
    """Anlässe von den Websites der Gebiete"""
    GD = '<h6>%s</h6><a class="x" href="https://www.gruesch-danusa.ch/event/a"><h5>Neujahr &amp; Fest</h5></a>'
    GD_DETAIL = "<p>Datum</p><p>1. Januar 2027</p><p>ab 11.00 Uhr</p><p>Ort</p><p>Bergstation</p><p>Pistenbericht</p>"
    FL = ('<div class="horizontal-teaser__date"><time datetimex>%s</time></div><h3 class="h4"><a href="/events/x_1" class="l">Ski- und\n Test</a></h3>')

    def lies(self, funktion, seiten):
        with mock.patch.object(ski, "laden", lambda url: next((s for teil, s in seiten.items() if teil in url), "")):
            return funktion("2027-01-01", "2027-01-31")

    def test_gruesch_mit_zeit_und_ort(self):
        seiten = {"/events": self.GD % "1.1.2027" + self.GD % "1.3.2027", "/event/a": self.GD_DETAIL}
        self.assertEqual(self.lies(ski.anlaesse_gruesch, seiten), [
            {"von": "2027-01-01", "titel": "Neujahr & Fest", "link": "https://www.gruesch-danusa.ch/event/a", "wann": "ab 11.00 Uhr, Bergstation"}])

    def test_flumserberg_ein_und_mehrtaegig(self):
        seiten = {"page=1": self.FL % "31.12.2026 13.00 Uhr" + self.FL % "31.12.2026 - 02.01.2027" + self.FL % "05.01.2027 19.00 Uhr",
                  "page=2": self.FL % "01.02.2027"}
        d = self.lies(ski.anlaesse_flumserberg, seiten)
        self.assertEqual([(a["von"], a.get("bis"), a.get("wann"), a["titel"]) for a in d],
                         [("2026-12-31", "2027-01-02", None, "Ski- und Test"), ("2027-01-05", None, "19.00 Uhr", "Ski- und Test")])

    def test_pizol_mit_absage_und_ort(self):
        eintrag = ('<div class="cpt-item" date-start="%s" date-end="%s" time-start="18:00"><a href="https://pizol.com/veranstaltungen/x/" title="x">'
                   '<div class="cpt-info"><p><b>Datum</b></p><p>Furt </p></div><h3 class="cpt-title"><p>%s</p></h3></a></div>')
        seite = eintrag % ("2027-01-01", "2027-01-01", "Abgesagt! Ski &#038; Rodeln") + eintrag % ("2027-01-09", "2027-01-10", "Test") + eintrag % ("2027-03-01", "2027-03-01", "Zu spät")
        d = self.lies(ski.anlaesse_pizol, {"pizol": seite})
        self.assertEqual(d[0], {"von": "2027-01-01", "titel": "Abgesagt! Ski & Rodeln", "wann": "18.00 Uhr, Furt", "link": "https://pizol.com/veranstaltungen/x/"})
        self.assertEqual([(a["von"], a.get("bis")) for a in d], [("2027-01-01", None), ("2027-01-09", "2027-01-10")])

    def test_malbun_ein_und_mehrtaegig(self):
        zeile = ('<tr><td class="sw-event-table__date">%s</td><td class="sw-event-table__title">St&ouml;ckli</td>'
                 '<td class="sw-event-table__optional sw-event-table__place">Täli</td><td class="sw-event-table__optional sw-event-table__time"> 07:00 – 20:00 </td></tr>')
        seite = '<table class="sw-event-table">' + "".join(zeile % x for x in ("30.01.27", "20.–\u206021.01.27", "31.12.–02.01.27", "13.03.27"))
        d = self.lies(ski.anlaesse_malbun, {"bergbahnen": seite})
        self.assertEqual([(a["von"], a.get("bis")) for a in d], [("2027-01-30", None), ("2027-01-20", "2027-01-21")] + [("2026-12-31", "2027-01-02")])
        self.assertEqual((d[0]["titel"], d[0]["wann"]), ("Stöckli", "07.00 bis 20.00 Uhr, Täli"))

    def test_umgebaute_seite_ist_ein_fehler_und_die_letzten_anlaesse_bleiben(self):
        alt = {"anlaesse": [{"von": "2027-01-01", "titel": "Fest"}]}
        for gid in ski.ANLAESSE:
            with mock.patch.object(ski, "laden", lambda url: "<p>neu</p>"), contextlib.redirect_stdout(io.StringIO()) as aus:
                self.assertEqual(ski.anlaesse({"id": gid}, alt), alt)
            self.assertIn("::warning::", aus.getvalue())


PLAN = '<a href="%s" target="_blank" class="PageHeader--gallerytoggle"><span class="PageHeader--gallerytoggle--label"><span class="Icon white" data-picto="pistenplan"></span> Pistenplan</span></a>'


class Pistenplan(unittest.TestCase):
    """Link zum Pistenplan von Schweiz Tourismus"""
    def plan(self, seite, alt=ALT, quellen=("ms:1",)):
        return pruefe(list(quellen), {"ms": seite, "sh": SH}, alt).get("plan")

    def test_link_wird_gelesen_und_auf_https_gestellt(self):
        andere = '<a href="https://a.ch/webcam" class="PageHeader--gallerytoggle"><span data-picto="webcam"></span> Webcam</a>'
        self.assertEqual(self.plan(MS + andere + PLAN % "http://a.ch/?id=37&amp;tab=map"), "https://a.ch/?id=37&tab=map")

    def test_link_bleibt_auch_wenn_die_lifte_von_der_zweiten_quelle_kommen(self):
        leer = "<h1>Schneebericht Test</h1><p>Es sind keine aktuellen Daten vorhanden</p>"
        self.assertEqual(self.plan(leer + PLAN % "https://a.ch/", quellen=("ms:1", "sh:x")), "https://a.ch/")

    def test_letzter_link_bleibt_wenn_er_fehlt_oder_die_quelle_ausfaellt(self):
        alt = ALT | {"plan": "https://a.ch/alt"}
        for seite in (MS, OSError("weg")):
            self.assertEqual(self.plan(seite, alt, ("ms:1", "sh:x")), "https://a.ch/alt")

    def test_ohne_link_oder_mit_unbrauchbarem_link_kein_feld(self):
        for seite in (MS, MS + PLAN % "", MS + PLAN % "javascript:alert(1)"):
            self.assertIsNone(self.plan(seite))


class Laden(unittest.TestCase):
    def setUp(self):
        ski.AUSFAELLE.clear()
        p = mock.patch.object(ski.time, "sleep")
        p.start(); self.addCleanup(p.stop)

    def test_abgebrochene_antwort_wird_wiederholt(self):
        gut = mock.MagicMock(); gut.__enter__.return_value.read.return_value = b"ok"
        halb = mock.MagicMock(); halb.__enter__.return_value.read.side_effect = http.client.IncompleteRead(b"o")
        with mock.patch.object(ski.urllib.request, "urlopen", side_effect=[halb, gut]):
            self.assertEqual(ski.laden("https://a.ch/1"), "ok")

    def test_tote_quelle_wird_nach_fuenf_ausfaellen_uebersprungen(self):
        with mock.patch.object(ski.urllib.request, "urlopen", side_effect=TimeoutError()) as auf:
            for i in range(8):
                with self.assertRaises(OSError):
                    ski.laden(f"https://a.ch/{i}")
            self.assertEqual(auf.call_count, 15)
            with self.assertRaises(OSError):
                ski.laden("https://b.ch/1")         # andere Quelle wird weiter versucht
            self.assertEqual(auf.call_count, 18)


class Lauf(unittest.TestCase):
    """main() mit eigenem Datenordner"""
    def lauf(self, seiten, alt=None):
        with tempfile.TemporaryDirectory() as t:
            gebiete = [{"id": f"m{i}", "quellen": ["ms:1"]} for i in range(2)] + [{"id": f"s{i}", "quellen": ["sh:x"]} for i in range(5)]
            (Path(t) / "gebiete.json").write_text(json.dumps({"gebiete": gebiete}))
            if alt:
                (Path(t) / "status.json").write_text(json.dumps({"gebiete": alt}))
            laden = lambda url: seiten["ms" if "myswitzerland" in url else "sh"]
            code = 0
            with mock.patch.object(ski, "DATA", Path(t)), mock.patch.object(ski, "laden", laden), \
                    mock.patch.object(sys, "argv", ["ski.py"]), contextlib.redirect_stdout(io.StringIO()):
                try:
                    ski.main()
                except SystemExit as e:
                    code = e.code
            return code, json.loads((Path(t) / "status.json").read_text())

    def test_alles_gut(self):
        code, s = self.lauf({"ms": MS, "sh": SH})
        self.assertEqual((code, s["gestoert"]), (0, []))

    def test_kleinere_quelle_umgebaut_meldet_fehler_und_schreibt_den_rest(self):
        code, s = self.lauf({"ms": "<h1>Schneebericht neu</h1>", "sh": SH})
        self.assertTrue(code)
        self.assertEqual(s["gestoert"], ["ms"])
        self.assertEqual(s["gebiete"]["s0"]["lifte_offen"], 3)

    def test_pistenangabe_faellt_ueberall_weg(self):
        ohne = lambda s: s.replace("Pisten (", "Abfahrten (").replace("Geöffnete Pisten", "Offene Pisten")
        alt = {g: {"lifte_offen": 1, "km_offen": 2} for g in ("m0", "m1", "s0", "s1", "s2", "s3", "s4")}
        code, s = self.lauf({"ms": ohne(MS), "sh": SH.replace("7/9 km", "")}, alt)
        self.assertTrue(code)
        self.assertEqual(s["gestoert"], ["Pisten-km"])


class Sichern(unittest.TestCase):
    """ski_plan.aktualisieren() gegen ein echtes, lokales Git-Repository"""
    def setUp(self):
        t = tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup)
        self.w = Path(t.name)
        self.git(self.w, "init", "-q", "--bare", "-b", "main", "fern")
        for n in ("a", "b"):
            self.git(self.w, "clone", "-q", "fern", n)
            self.git(self.w / n, "config", "user.name", "t"); self.git(self.w / n, "config", "user.email", "t@example.com")
            if n == "a":                          # a ist der Lauf der Skikarte, b eine andere Action
                (self.w / "a/ski/data").mkdir(parents=True); (self.w / "a/.github/scripts").mkdir(parents=True)
                (self.w / "a/ski/data/status.json").write_text("alt")
                self.git(self.w / "a", "add", "."); self.git(self.w / "a", "commit", "-qm", "start"); self.git(self.w / "a", "push", "-qu", "origin", "main")

    def git(self, ordner, *args):
        return subprocess.run(["git", *args], cwd=ordner, check=True, capture_output=True, text=True).stdout

    def skript(self, text):
        (self.w / "a/.github/scripts/ski.py").write_text(text)

    def aktualisieren(self):
        with mock.patch.object(ski_plan, "WURZEL", self.w / "a"), mock.patch.object(ski_plan.time, "sleep"):
            return ski_plan.aktualisieren()

    def test_gute_daten_werden_auch_bei_teilausfall_gesichert(self):
        self.skript("import sys; open('ski/data/status.json','w').write('neu'); sys.exit('Quelle gestört')")
        self.assertNotEqual(self.aktualisieren(), 0)
        self.assertEqual(self.git(self.w / "fern", "show", "main:ski/data/status.json"), "neu")

    def test_fremder_push_dazwischen_verliert_den_lauf_nicht(self):
        # b schiebt genau zwischen pull und push einen Commit ein
        self.skript("open('ski/data/status.json','w').write('neu')")
        (self.w / "b/x").write_text("x"); self.git(self.w / "b", "add", "x"); self.git(self.w / "b", "commit", "-qm", "fremd")
        echt, offen = ski_plan.git, [True]
        def git(*args):
            if args[0] == "push" and offen:
                offen.clear(); self.git(self.w / "b", "push", "-q")
            echt(*args)
        with mock.patch.object(ski_plan, "git", git):
            self.assertEqual(self.aktualisieren(), 0)
        self.assertEqual(self.git(self.w / "fern", "show", "main:ski/data/status.json"), "neu")
        self.assertEqual(self.git(self.w / "fern", "show", "main:x"), "x")


if __name__ == "__main__":
    unittest.main()
