// Exports and imports: PNG, animated GIF and WebM recordings, statistics as CSV, the shareable link,
// and creature files (pattern export, import with validation, "my creatures" kept in the browser).
(function () {
    'use strict';

    const app = window.leniaApp;
    const $ = app.$;
    const Pattern = window.LeniaPattern;
    const Stats = window.LeniaStats;
    const { GifEncoder } = window.LeniaGif;

    const MAX_GIF_FRAMES = 120;
    const MAX_VIDEO_SECONDS = 60;
    const MAX_MINE = 100;
    const MAX_MINE_BYTES = 2 * 1024 * 1024;

    function download(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }

    const baseName = () => `lenia-${app.entry && /^[a-z0-9_-]+$/.test(app.entry.id) ? app.entry.id : 'world'}`;

    // --- PNG ------------------------------------------------------------------------------------

    function png() {
        const hover = app.hover;
        app.hideOverlay = true;
        app.render();
        $('world').toBlob((blob) => {
            app.hideOverlay = false;
            app.hover = hover;
            if (blob) download(blob, `${baseName()}-step-${app.world.steps}.png`);
        }, 'image/png');
    }

    // --- GIF ------------------------------------------------------------------------------------

    let gif = null;

    function toggleGif() {
        if (gif) {
            finishGif();
            return;
        }
        const w = app.world;
        const zoom = w.cols <= 128 ? 2 : 1;
        gif = { encoder: null, zoom, frames: 0, limit: w.cols >= 512 ? 40 : MAX_GIF_FRAMES, width: w.cols * zoom, height: w.rows * zoom };
        app.wantIndices = true;
        $('gif').classList.add('active');
        $('gif').textContent = 'Stop GIF';
        if (!app.running) app.setRunning(true);
    }

    function captureGifFrame(colours) {
        const g = gif;
        const w = app.world;
        if (!g || !app.indices) return;
        if (!g.encoder) g.encoder = new GifEncoder(g.width, g.height, colours.table, { delay: 4 });
        const z = g.zoom;
        let frame = app.indices;
        if (z > 1) {
            frame = new Uint8Array(g.width * g.height);
            for (let y = 0; y < g.height; y++) {
                const src = Math.floor(y / z) * w.cols;
                for (let x = 0; x < g.width; x++) frame[y * g.width + x] = app.indices[src + Math.floor(x / z)];
            }
        }
        g.encoder.addFrame(frame);
        g.frames++;
        $('gif-status').textContent = `recording ${g.frames} / ${g.limit}`;
        if (g.frames >= g.limit) finishGif();
    }

    function finishGif() {
        const g = gif;
        gif = null;
        app.wantIndices = false;
        $('gif').classList.remove('active');
        $('gif').textContent = 'Record GIF';
        if (!g || !g.encoder || g.frames === 0) {
            $('gif-status').textContent = '';
            return;
        }
        const bytes = g.encoder.finish();
        $('gif-status').textContent = `${g.frames} frames, ${(bytes.length / 1024).toFixed(0)} kB`;
        download(new Blob([bytes], { type: 'image/gif' }), `${baseName()}.gif`);
    }

    // Capture on every frame that was drawn while recording (not on pointer-only redraws).
    let lastStep = -1;
    app.on('draw', (colours) => {
        if (!gif || app.world.steps === lastStep) return;
        lastStep = app.world.steps;
        captureGifFrame(colours);
    });

    // --- video ----------------------------------------------------------------------------------

    let video = null;

    function videoType() {
        if (typeof MediaRecorder === 'undefined' || !$('world').captureStream) return '';
        return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    }

    function toggleVideo() {
        if (video) {
            video.recorder.stop();
            return;
        }
        const type = videoType();
        if (!type) {
            app.notice('This browser cannot record video from a canvas; use the GIF recording instead.', true);
            return;
        }
        const stream = $('world').captureStream(30);
        const chunks = [];
        const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 });
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = () => {
            clearTimeout(video.timer);
            video = null;
            app.hideOverlay = false;
            $('video').classList.remove('active');
            $('video').textContent = 'Record video';
            if (chunks.length) {
                const blob = new Blob(chunks, { type: 'video/webm' });
                $('gif-status').textContent = `video ${(blob.size / 1024).toFixed(0)} kB`;
                download(blob, `${baseName()}.webm`);
            }
        };
        recorder.start(250);
        video = { recorder, timer: setTimeout(() => recorder.stop(), MAX_VIDEO_SECONDS * 1000) };
        app.hideOverlay = true;
        $('video').classList.add('active');
        $('video').textContent = 'Stop video';
        if (!app.running) app.setRunning(true);
    }

    // --- statistics and link --------------------------------------------------------------------

    function csv() {
        download(new Blob([app.recorder.toCsv()], { type: 'text/csv' }), `${baseName()}-statistics.csv`);
    }

    async function copyLink() {
        const text = app.linkText();
        $('link-text').value = text;
        try {
            await navigator.clipboard.writeText(text);
            app.notice('Link copied. It holds the creature, rule, view and colours.');
        } catch (err) {
            app.notice('The link is in the Files panel, ready to copy.');
            app.showTab('files');
            $('link-text').select();
        }
    }

    // --- creature files -------------------------------------------------------------------------

    // The world's main pattern as a catalogue entry.
    function currentEntry(id = 'custom', name = 'Custom pattern') {
        const w = app.world;
        const p = Pattern.cropAround(w.cells, w.rows, w.cols);
        const samples = app.recorder.samples;
        const kind = Stats.estimateKind(samples, w.rule.radius);
        const s = samples[samples.length - 1];
        return {
            id, name, kind: Pattern.KINDS.includes(kind) ? kind : 'unknown', family: '', rule: w.rule, rows: p.rows, cols: p.cols,
            cells: Pattern.encodeCells(p.values), speed: s ? Number(Math.min(s.speed, 1000).toFixed(4)) : 0,
            notes: `exported at step ${w.steps}`,
        };
    }

    function exportPattern() {
        const entry = currentEntry();
        $('pattern-text').value = JSON.stringify(entry, null, 1);
        return entry;
    }

    function note(text, bad = false) {
        const el = $('files-note');
        el.textContent = text;
        el.classList.toggle('error', bad);
    }

    // Validate text from the box or a file; one entry is loaded, several are added to the menu.
    function importText(text, source) {
        try {
            const list = Pattern.parseCatalogue(text);
            if (!list.length) throw new RangeError('the file holds no creatures');
            if (list.length === 1) {
                app.loadEntry(list[0]);
                note(`Loaded ${list[0].name}.`);
            } else {
                app.imported = list.map((c) => Object.assign({}, c, { family: c.family || 'Imported' }));
                app.fillCreatureSelect();
                app.selectCreature(app.imported[0].id);
                note(`Added ${list.length} creatures from ${source} to the menu (family Imported).`);
            }
        } catch (err) {
            note(`Could not load ${source}: ${err.message}`, true);
        }
    }

    function loadPattern() {
        importText($('pattern-text').value, 'the text');
    }

    function openFile(file) {
        if (!file) return;
        if (file.size > Pattern.MAX_FILE_BYTES) {
            note('That file is larger than 16 MB.', true);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => importText(String(reader.result), file.name.slice(0, 60));
        reader.onerror = () => note('The file could not be read.', true);
        reader.readAsText(file);
    }

    function slug(text) {
        return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'mine';
    }

    function saveMine() {
        const name = $('save-name').value.trim().slice(0, 40) || 'My creature';
        if (app.mine.length >= MAX_MINE) {
            note(`At most ${MAX_MINE} creatures can be kept.`, true);
            return;
        }
        let id = `mine-${slug(name)}`;
        for (let n = 2; app.creatures().some((c) => c.id === id); n++) id = `mine-${slug(name)}-${n}`;
        const entry = Object.assign(currentEntry(id, name), { family: 'Mine' });
        if (entry.cells.length * app.mine.length > MAX_MINE_BYTES) {
            note('The browser copy is full; forget some creatures first.', true);
            return;
        }
        app.mine.push(entry);
        if (!app.saveMine()) note('Saved for this session only: the browser refused to store it.', true);
        else note(`Saved ${name}; it is in the menu under Mine.`);
        app.fillCreatureSelect();
    }

    function clearMine() {
        app.mine = [];
        app.saveMine();
        app.fillCreatureSelect();
        note('Forgot all saved creatures.');
    }

    $('png').addEventListener('click', png);
    $('gif').addEventListener('click', toggleGif);
    $('video').addEventListener('click', toggleVideo);
    $('link').addEventListener('click', copyLink);
    $('pattern-export').addEventListener('click', exportPattern);
    $('pattern-load').addEventListener('click', loadPattern);
    $('pattern-download').addEventListener('click', () => {
        const entry = exportPattern();
        download(new Blob([JSON.stringify(entry, null, 1)], { type: 'application/json' }), `${baseName()}-pattern.json`);
    });
    $('pattern-file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
    $('save-mine').addEventListener('click', saveMine);
    $('clear-mine').addEventListener('click', clearMine);
    app.on('tab', (t) => { if (t === 'files') $('link-text').value = app.linkText(); });

    app.exports = { png, toggleGif, toggleVideo, csv, copyLink, exportPattern, importText, currentEntry };
})();
