// =====================================================================
//  Unterlegplatte (Distanzplatte) für SwitchBot Lock Ultra – Montageset A
//  Parametrisch: alle Maße in mm. In OpenSCAD öffnen, Werte anpassen,
//  F6 (Rendern) und als STL exportieren.
// =====================================================================

/* [Platte] */
dicke          = 10;    // Stärke der Platte = wie weit der Zylinder zu weit übersteht
breite         = 64;    // Außenbreite (Montageplatte A + etwas Rand)
hoehe          = 120;   // Außenhöhe
eckradius      = 8;     // Rundung der Ecken
fase           = 0.8;   // Fase an der Oberkante

/* [Zylinder-Ausschnitt] */
// "euro" = Profilzylinder-Form, "rund" = runder Ausschnitt (z.B. für Rosette)
ausschnitt     = "euro"; // [euro, rund]
spiel          = 1.5;   // Luft rund um den Zylinder
rund_durchm    = 40;    // nur bei "rund": Durchmesser
// Lage der Drehachse des Zylinders, gemessen von der Plattenmitte
achse_x        = 0;     // + = nach rechts
achse_y        = 0;     // + = nach oben

/* [Optional: Zentriertasche für Montageplatte A] */
tasche         = false;
tasche_breite  = 60;
tasche_hoehe   = 112;
tasche_radius  = 6;
tasche_tiefe   = 1;

/* [Optional: Schraubenlöcher] */
schrauben      = false;
schraube_d     = 3.5;
senkkopf_d     = 7;
schraube_abst  = 95;    // Abstand der 2 Löcher (vertikal)

$fn = 96;

module rrect(w, h, r) {
    offset(r) square([w - 2*r, h - 2*r], center = true);
}

module euro_profil(c) {
    // Profilzylinder DIN 18252: Kreis Ø17, Steg 10 breit, Gesamthöhe 33
    circle(r = 8.5 + c);
    hull() {
        circle(r = 5 + c);
        translate([0, -19.5]) circle(r = 5 + c);
    }
}

module ausschnitt2d() {
    translate([achse_x, achse_y])
        if (ausschnitt == "euro") euro_profil(spiel);
        else circle(d = rund_durchm + 2*spiel);
}

difference() {
    // Grundkörper mit Fase oben
    hull() {
        linear_extrude(dicke - fase) rrect(breite, hoehe, eckradius);
        linear_extrude(dicke) rrect(breite - 2*fase, hoehe - 2*fase, eckradius - fase);
    }
    // Zylinder-Ausschnitt
    translate([0, 0, -1]) linear_extrude(dicke + 2) ausschnitt2d();
    // Zentriertasche
    if (tasche)
        translate([0, 0, dicke - tasche_tiefe])
            linear_extrude(tasche_tiefe + 1) rrect(tasche_breite, tasche_hoehe, tasche_radius);
    // Schraubenlöcher (Senkkopf oben)
    if (schrauben)
        for (s = [-1, 1]) translate([achse_x, achse_y + s * schraube_abst / 2, 0]) {
            translate([0, 0, -1]) cylinder(d = schraube_d, h = dicke + 2);
            translate([0, 0, dicke - (senkkopf_d - schraube_d) / 2]) cylinder(d1 = schraube_d, d2 = senkkopf_d, h = (senkkopf_d - schraube_d) / 2 + 0.01);
            translate([0, 0, dicke]) cylinder(d = senkkopf_d, h = 1);
        }
}
