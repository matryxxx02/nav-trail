import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;

//! Couleurs de l'app (vert bouteille, trace magenta).
module Colors {
    const GREEN = 0x358E61;
    const GREEN_DEEP = 0x1C5E3D;
    const TRACK = 0xE6007E;
    const RED = 0xD01818;
    const ORANGE = 0xF07800;
    const BLUE = 0x1E6BFF;
    const YELLOW = 0xFFD000;
    const GREY = 0x8A8A8A;
    const DARK = 0x1E1E1E;
}

//! Dessins vectoriels : flèches de manœuvre, drapeau, position.
module Draw {
    //! Rotation dans le repère écran (y vers le bas), angle en degrés dans le sens horaire.
    function rot(px as Numeric, py as Numeric, deg as Numeric) as Array<Float> {
        var a = Math.toRadians(deg);
        var c = Math.cos(a), s = Math.sin(a);
        return [(px * c - py * s).toFloat(), (px * s + py * c).toFloat()];
    }

    function antialias(dc as Graphics.Dc) as Void {
        if (dc has :setAntiAlias) { dc.setAntiAlias(true); }
    }

    function isRound() as Boolean {
        return System.getDeviceSettings().screenShape == System.SCREEN_SHAPE_ROUND;
    }

    //! Orientation de la branche selon la manœuvre (0 = tout droit, + = droite).
    function angleOf(m as Number) as Number {
        if (m == M_SLIGHT_LEFT) { return -45; }
        if (m == M_LEFT) { return -90; }
        if (m == M_SHARP_LEFT) { return -135; }
        if (m == M_SLIGHT_RIGHT) { return 45; }
        if (m == M_RIGHT) { return 90; }
        if (m == M_SHARP_RIGHT) { return 135; }
        return 0;
    }

    //! Pointe de flèche : base (bx, by), orientée selon `deg`, de longueur h.
    function head(dc as Graphics.Dc, bx as Numeric, by as Numeric, deg as Numeric, h as Numeric) as Void {
        var tip = rot(0, -h, deg);
        var l = rot(-h * 0.75, 0, deg);
        var r = rot(h * 0.75, 0, deg);
        dc.fillPolygon([[bx + tip[0], by + tip[1]], [bx + l[0], by + l[1]], [bx + r[0], by + r[1]]]);
    }

    //! Icône de manœuvre centrée sur (cx, cy), dans un carré de côté s, couleur courante.
    function maneuver(dc as Graphics.Dc, m as Number, cx as Numeric, cy as Numeric, s as Numeric) as Void {
        var w = (s * 0.14).toNumber();
        if (w < 3) { w = 3; }
        dc.setPenWidth(w);
        if (m == M_ARRIVE) { flag(dc, cx, cy, s); return; }
        if (m == M_UTURN) {
            var r = s * 0.2;
            var top = cy - s * 0.12;
            dc.drawLine(cx + r, cy + s * 0.5, cx + r, top);
            dc.drawArc(cx, top, r, Graphics.ARC_COUNTER_CLOCKWISE, 0, 180);
            dc.drawLine(cx - r, top, cx - r, cy + s * 0.12);
            head(dc, cx - r, cy + s * 0.12, 180, s * 0.3);
            return;
        }
        var a = angleOf(m);
        if (a == 0) {
            dc.drawLine(cx, cy + s * 0.5, cx, cy - s * 0.18);
            head(dc, cx, cy - s * 0.18, 0, s * 0.32);
            return;
        }
        // décalage pour que la flèche reste centrée dans son carré
        var ox = cx - (a > 0 ? 1 : -1) * s * (a.abs() == 90 ? 0.16 : 0.1);
        var py = cy + (a.abs() == 135 ? -0.05 : 0.05) * s;
        dc.drawLine(ox, cy + s * 0.5, ox, py);
        dc.fillCircle(ox, py, w / 2);
        var d = rot(0, -s * 0.28, a);
        var ex = ox + d[0], ey = py + d[1];
        dc.drawLine(ox, py, ex, ey);
        head(dc, ex, ey, a, s * 0.3);
    }

    //! Drapeau à damier (arrivée).
    function flag(dc as Graphics.Dc, cx as Numeric, cy as Numeric, s as Numeric) as Void {
        var px = cx - s * 0.28;
        dc.drawLine(px, cy + s * 0.5, px, cy - s * 0.45);
        var cell = (s * 0.2).toNumber();
        var x0 = (px + 1).toNumber(), y0 = (cy - s * 0.45).toNumber();
        dc.drawRectangle(x0, y0, cell * 3, cell * 2);
        for (var r = 0; r < 2; r++) {
            for (var c = 0; c < 3; c++) {
                if ((r + c) % 2 == 0) { dc.fillRectangle(x0 + c * cell, y0 + r * cell, cell, cell); }
            }
        }
    }

    //! Grande flèche pleine orientée (retour vers la trace).
    function arrow(dc as Graphics.Dc, cx as Numeric, cy as Numeric, s as Numeric, deg as Numeric) as Void {
        var sx = [0.0, 0.42, 0.16, 0.16, -0.16, -0.16, -0.42];
        var sy = [-0.5, -0.04, -0.04, 0.5, 0.5, -0.04, -0.04];
        var pts = [] as Array<[Numeric, Numeric]>;
        for (var i = 0; i < sx.size(); i++) {
            var p = rot(sx[i] * s, sy[i] * s, deg);
            pts.add([cx + p[0], cy + p[1]]);
        }
        dc.fillPolygon(pts);
    }

    //! Flèche de position (bleue cerclée de blanc), orientée selon `deg`.
    function position(dc as Graphics.Dc, cx as Numeric, cy as Numeric, k as Numeric, deg as Numeric) as Void {
        var sx = [0, 9, 0, -9];
        var sy = [-12, 9, 4, 9];
        var outer = [] as Array<[Numeric, Numeric]>, inner = [] as Array<[Numeric, Numeric]>;
        for (var i = 0; i < sx.size(); i++) {
            var p = rot(sx[i] * k * 1.35, sy[i] * k * 1.35, deg);
            outer.add([cx + p[0], cy + p[1]]);
            var q = rot(sx[i] * k, sy[i] * k, deg);
            inner.add([cx + q[0], cy + q[1]]);
        }
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(outer);
        dc.setColor(Colors.BLUE, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(inner);
    }

    //! Valeur + unité centrées sur cx (unité plus petite, alignée en bas).
    function valueUnit(dc as Graphics.Dc, cx as Numeric, cy as Numeric, value as String, unit as String,
                       font as Graphics.FontType, unitFont as Graphics.FontType) as Void {
        var wv = dc.getTextWidthInPixels(value, font);
        var wu = dc.getTextWidthInPixels(unit, unitFont);
        var gap = 4;
        var x0 = cx - (wv + gap + wu) / 2;
        var hv = dc.getFontHeight(font), hu = dc.getFontHeight(unitFont);
        dc.drawText(x0, cy - hv / 2, font, value, Graphics.TEXT_JUSTIFY_LEFT);
        dc.drawText(x0 + wv + gap, cy + hv / 2 - hu - hv / 10, unitFont, unit, Graphics.TEXT_JUSTIFY_LEFT);
    }

    //! Police chiffres si le texte ne contient que des chiffres et « : »,
    //! sinon police texte (les polices chiffres n'ont pas la virgule).
    function numFont(s as String, numeric as Graphics.FontType, fallback as Graphics.FontType) as Graphics.FontType {
        var chars = s.toCharArray();
        for (var i = 0; i < chars.size(); i++) {
            var c = chars[i].toNumber();
            // chiffres (48-57) et « : » (58)
            if (c < 48 || c > 58) { return fallback; }
        }
        return numeric;
    }
}
