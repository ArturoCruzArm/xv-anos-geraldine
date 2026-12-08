// selector-sb-inline.js — Supabase sync para selectores inline Foro 7
// Slug: xv-anos-geraldine | Storage key: xv_geraldine
// v2: Compatible con trigger check_code_version (code_version + clock)
(function () {
    var SUPABASE_URL  = 'https://nzpujmlienzfetqcgsxz.supabase.co';
    var SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im56cHVqbWxpZW56ZmV0cWNnc3h6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2ODYzMzYsImV4cCI6MjA5MDI2MjMzNn0.xl3lsb-KYj5tVLKTnzpbsdEGoV9ySnswH4eyRuyEH1s';
    var EVENTO_SLUG   = 'xv-anos-geraldine';
    var SB_KEY        = 'xv_geraldine';
    var SB_H = { 'apikey': SUPABASE_ANON, 'Authorization': 'Bearer ' + SUPABASE_ANON, 'Content-Type': 'application/json' };

    var SESSION_KEY = 'foro7_sid';
    var sid = localStorage.getItem(SESSION_KEY);
    if (!sid) { sid = crypto.randomUUID(); localStorage.setItem(SESSION_KEY, sid); }

    var eventoId   = null;
    var sbOk       = true;
    var _syncing   = false;
    var _syncTimer = null;

    // Clock para el snapshot (una sola foto_index=0)
    var CLOCK_KEY = SB_KEY + '_clock';
    function getClock() {
        try { return Number(localStorage.getItem(CLOCK_KEY) || '0'); } catch(e) { return 0; }
    }
    function bumpClock() {
        var n = getClock() + 1;
        try { localStorage.setItem(CLOCK_KEY, String(n)); } catch(e) {}
        return n;
    }

    async function getEventoId() {
        if (eventoId) return eventoId;
        var r = await fetch(SUPABASE_URL + '/rest/v1/eventos?slug=eq.' + EVENTO_SLUG + '&select=id&limit=1', { headers: SB_H });
        var rows = await r.json();
        eventoId = rows[0] ? rows[0].id : null;
        return eventoId;
    }

    // Sync selections snapshot to Supabase (single row, foto_index=0)
    async function sbSync(sels) {
        if (!sbOk) return;
        try {
            var eid = await getEventoId();
            if (!eid) return;

            var entries = Object.entries(sels).filter(function(e) {
                var s = e[1];
                return s && ((s.categories && s.categories.length) || s.notes);
            });

            var snapshot = {};
            entries.forEach(function(e) { snapshot[e[0]] = e[1]; });

            var clock = bumpClock();
            snapshot._sync = { clock: clock, sid: sid, updatedAt: new Date().toISOString() };

            await fetch(SUPABASE_URL + '/rest/v1/selecciones?on_conflict=evento_id,foto_index', {
                method: 'POST',
                headers: Object.assign({}, SB_H, { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
                body: JSON.stringify([{
                    evento_id: eid,
                    session_id: sid,
                    foto_index: 0,
                    impresion: false,
                    invitacion: false,
                    descartada: false,
                    ampliacion: entries.length > 0,
                    datos: snapshot,
                    code_version: 5
                }])
            });
        } catch(e) { sbOk = false; }
    }

    async function sbLoad(isPoll) {
        if (!sbOk) return;
        try {
            var eid = await getEventoId();
            if (!eid) return;
            var r = await fetch(
                SUPABASE_URL + '/rest/v1/selecciones?evento_id=eq.' + eid + '&select=foto_index,datos',
                { headers: SB_H }
            );
            var rows = await r.json();

            // Merge all datos snapshots from Supabase
            var sb = {};
            rows.forEach(function(row) {
                if (row.datos && typeof row.datos === 'object') {
                    Object.keys(row.datos).forEach(function(k) {
                        if (k !== '_sync') sb[k] = row.datos[k];
                    });
                }
            });

            // Update clock from DB
            rows.forEach(function(row) {
                if (row.datos && row.datos._sync && row.datos._sync.clock) {
                    var dbClock = Number(row.datos._sync.clock);
                    if (dbClock > getClock()) {
                        try { localStorage.setItem(CLOCK_KEY, String(dbClock)); } catch(e) {}
                    }
                }
            });

            // Si la BD no tiene selecciones, nunca borrar lo local
            var sbVacio = !Object.keys(sb).length;
            var merged;
            if (isPoll) {
                if (sbVacio) return;
                merged = sb;
            } else {
                var local = {};
                try { local = JSON.parse(localStorage.getItem(SB_KEY) || '{}'); } catch(e) {}
                merged = Object.assign({}, sb);
                Object.entries(local).forEach(function(e) {
                    var s = e[1];
                    if (s && ((s.categories && s.categories.length) || s.notes)) merged[e[0]] = s;
                });
            }

            _syncing = true;
            try {
                localStorage.setItem(SB_KEY, JSON.stringify(merged));
                // Actualizar la variable en memoria del selector (antes solo se escribía localStorage)
                if (typeof window.applySbSelections === 'function') window.applySbSelections(merged);
                if (typeof renderGallery === 'function') renderGallery();
            } finally { _syncing = false; }

            if (!isPoll) {
                if (Object.keys(merged).length) sbSync(merged).catch(function(){});
                sbRegistrarVisita();
                mostrarBanner(merged);
            }
        } catch(e) { sbOk = false; }
    }

    async function sbRegistrarVisita() {
        try {
            var eid = await getEventoId();
            if (!eid) return;
            await fetch(SUPABASE_URL + '/rest/v1/visitas', {
                method: 'POST',
                headers: Object.assign({}, SB_H, { 'Prefer': 'return=minimal' }),
                body: JSON.stringify({ evento_id: eid, pagina: 'selector', session_id: sid })
            });
        } catch(e) {}
    }

    function mostrarBanner(sels) {
        if (document.getElementById('banner-sin-sel')) return;
        if (Object.keys(sels).some(function(k) { var s = sels[k]; return s && s.categories && s.categories.length; })) return;
        var cfg = window.CONFIG || window.LIMITS || {};
        var fecha = cfg.fechaEvento || cfg.fecha;
        if (fecha && new Date(fecha) > new Date()) return;
        var banner = document.createElement('div');
        banner.id = 'banner-sin-sel';
        banner.style.cssText = 'background:#78350f;color:#fcd34d;text-align:center;padding:12px 20px;font-size:.88rem;position:sticky;top:0;z-index:200;line-height:1.5;';
        banner.innerHTML = '\uD83D\uDCF8 <strong>\u00a1Tus fotos est\u00e1n listas!</strong> A\u00fan no has seleccionado ninguna. \u00a1Empieza ahora! <button onclick="this.parentElement.remove();try{if(typeof saveState===\'function\')saveState();}catch(e){}" style="margin-left:12px;background:transparent;border:1px solid #fcd34d;color:#fcd34d;padding:1px 8px;border-radius:4px;cursor:pointer;">\u00d7</button>';
        document.body.insertBefore(banner, document.body.firstChild);
    }

    // Patch localStorage to detect saves from inline selector
    var _origSet = localStorage.setItem.bind(localStorage);
    localStorage.setItem = function(key, value) {
        _origSet(key, value);
        if (key === SB_KEY && !_syncing) {
            clearTimeout(_syncTimer);
            _syncTimer = setTimeout(function() {
                try { sbSync(JSON.parse(value)); } catch(e) {}
            }, 600);
        }
    };

    // Al volver de background, sincronizar desde BD
    document.addEventListener('visibilitychange', function() {
        if (!document.hidden && sbOk) sbLoad(true);
    });

    document.addEventListener('DOMContentLoaded', function() {
        sbLoad(false);
        setInterval(function() {
            if (document.hidden) return;
            var open = window.modalOpen ||
                document.querySelector('.modal[style*="block"],.modal.active,.modal.show,#photoModal[style*="flex"],#photoModal[style*="block"]');
            if (!open) sbLoad(true);
        }, 120000); // Disk IO: antes 30 s y aun con pestana oculta
        document.addEventListener("visibilitychange", function() { if (!document.hidden) sbLoad(true); });
    });
})();
