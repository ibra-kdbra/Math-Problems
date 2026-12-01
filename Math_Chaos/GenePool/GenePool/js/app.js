// The page: animation loop, camera, mouse tools and keys, the tabs and their controls, and file actions.
// window.genepool exposes the running app (world, camera, advance(n), newPool(...), select(id)) for the console
// and the tests. The simulation itself lives in the other files and knows nothing about the page.
(function () {
    'use strict';
    const GP = window.GenePool;
    const {
        SCENARIOS, createWorld, resolvePreset, World, DEFAULT_PARAMS, PARAM_SPECS, Camera, Renderer, CHARTS, drawChart, historyCsv,
        TRACKING_MODES, PAGES, SWIMBOT_NAMES, SWIMBOTS, swimbotGenome, validateGenome, GENOME_FORMAT, GENOME_VERSION,
    } = GP;

    const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];   // steps per frame
    const FASTEST_MS = 12;                        // time budget per frame in the "fastest" mode
    const TOOLS = ['select', 'creature', 'food', 'wall', 'erase'];
    const GROUPS = [
        ['Food', ['foodRate', 'foodEnergy', 'maxFood', 'foodKinds']],
        ['Life and birth', ['mutationRate', 'maxPopulation', 'maxAge', 'startEnergy', 'birthEnergy', 'fullEnergy', 'matureAge', 'mateCooldown']],
        ['Senses and mating', ['sightRadius', 'mouthRadius', 'mateReach']],
        ['Cost of living', ['basalCost', 'swimCost']],
        ['Water', ['normalDrag', 'tangentDrag']],
        ['Collisions', ['collisions', 'restitution', 'friction']],
    ];
    const $ = (id) => document.getElementById(id);

    const query = new URLSearchParams(location.search);
    const canvas = $('pool');
    // ?embed=1: shown inside the documentation site, which supplies the title and the frame.
    const EMBED = query.get('embed') === '1';
    if (EMBED) document.documentElement.classList.add('embed');

    function store(key, value) {
        try {
            if (value === undefined) return localStorage.getItem(key);
            localStorage.setItem(key, value);
        } catch {
            // private mode or blocked storage: the page works without remembering
        }
        return null;
    }

    const app = {
        world: null,
        camera: new Camera(),
        renderer: new Renderer(canvas),
        view: { selectedId: null, showMarks: false, showGoals: true, trails: 'selected', flashes: true, draft: null },
        tracking: 'free',
        tool: 'select',
        tweaks: {},         // ecosystem settings the user changed; they carry over to new pools
        paused: query.get('paused') === '1',
        speedIndex: 3,
        fastest: false,
        renderOff: false,
        carry: 0,           // fractional steps owed at slow speeds
        frames: 0,
        rate: { steps: 0, frames: 0, since: performance.now(), steps_s: 0, fps: 0 },
        tab: 'pool',
        inspector: null,

        newPool(preset, seed) {
            const key = resolvePreset(preset) || 'random';
            this.install(createWorld(key, seed, this.tweaks));
            setStatus(`New ${SCENARIOS[key].label.toLowerCase()} pool, seed "${seed}".`);
        },

        install(world) {
            this.world = world;
            this.view.selectedId = null;
            this.carry = 0;
            this.renderer.clearTrails();
            this.renderer.resize();
            this.camera.fit(world, this.renderer.width, this.renderer.height);
            syncControls();
            updateAddress();
            refreshPanels(true);
            this.render();
            announce(`New pool: step ${world.time}, ${world.creatures.length} creatures.`);
        },

        // Run n simulation steps now (whatever the pause state) and redraw.
        advance(n = 1) {
            for (let i = 0; i < n; i++) this.world.step();
            this.rate.steps += n;
            this.render();
            refreshPanels(true);
            return this.world.time;
        },

        selected() {
            return this.view.selectedId === null ? null : this.world.creatureById.get(this.view.selectedId) || null;
        },

        select(id) {
            this.view.selectedId = id;
            this.inspector.refresh();
        },

        render() {
            if (!this.renderOff) this.renderer.draw(this.world, this.camera, this.view);
            drawHud();
        },
    };
    window.genepool = app;

    // ----- status, address bar -----

    function setStatus(text, error = false) {
        const el = $('status');
        el.textContent = text;
        el.classList.toggle('error', error);
    }

    function announce(text) {
        $('hud-live').textContent = text;
    }

    // Put the seed and preset in the address so that a reload repeats the run (not possible on some file:// pages).
    function updateAddress() {
        if (EMBED) return;
        try {
            const q = new URLSearchParams(location.search);
            q.set('seed', app.world.seed);
            q.set('preset', app.world.scenario);
            q.delete('paused');
            history.replaceState(null, '', `${location.pathname}?${q}`);
        } catch {
            // the address simply stays as it was
        }
    }

    // ----- tabs -----

    const TAB_NAMES = ['pool', 'swimbot', 'tweak', 'graph', 'info'];

    function selectTab(name, focus = false) {
        if (!TAB_NAMES.includes(name)) name = 'pool';
        app.tab = name;
        for (const t of TAB_NAMES) {
            const on = t === name;
            const button = $(`tab-btn-${t}`);
            button.setAttribute('aria-selected', String(on));
            button.tabIndex = on ? 0 : -1;
            $(`tab-${t}`).hidden = !on;
            if (on && focus) button.focus();
        }
        store('genepool-tab', name);
        refreshPanels(true);
    }

    function setupTabs() {
        for (const t of TAB_NAMES) {
            const button = $(`tab-btn-${t}`);
            button.addEventListener('click', () => selectTab(t));
            button.addEventListener('keydown', (e) => {
                const i = TAB_NAMES.indexOf(t);
                let next = null;
                if (e.key === 'ArrowRight') next = (i + 1) % TAB_NAMES.length;
                else if (e.key === 'ArrowLeft') next = (i + TAB_NAMES.length - 1) % TAB_NAMES.length;
                else if (e.key === 'Home') next = 0;
                else if (e.key === 'End') next = TAB_NAMES.length - 1;
                if (next === null) return;
                e.preventDefault();
                e.stopPropagation();
                selectTab(TAB_NAMES[next], true);
            });
        }
    }

    // ----- controls -----

    function paramText(spec, v) {
        if (spec.key === 'collisions') return v ? 'on' : 'off';
        return `${v.toFixed(spec.digits)} ${spec.unit}`.trim();
    }

    function setupTweak() {
        const host = $('tweak-list');
        const byKey = Object.fromEntries(PARAM_SPECS.map((s) => [s.key, s]));
        for (const [title, keys] of GROUPS) {
            const group = document.createElement('fieldset');
            const legend = document.createElement('legend');
            legend.textContent = title;
            group.append(legend);
            for (const key of keys) {
                const spec = byKey[key];
                const wrap = document.createElement('div');
                wrap.className = 'tweak';
                const label = document.createElement('label');
                label.htmlFor = `p-${key}`;
                label.textContent = spec.label;
                const out = document.createElement('output');
                out.id = `p-${key}-out`;
                out.htmlFor = `p-${key}`;
                const input = document.createElement('input');
                input.id = `p-${key}`;
                if (key === 'collisions') {
                    input.type = 'checkbox';
                    label.className = 'check';
                    label.prepend(input);
                    wrap.append(label, out);
                } else {
                    input.type = 'range';
                    input.min = String(spec.min);
                    input.max = String(spec.max);
                    input.step = String(spec.step);
                    wrap.append(label, out, input);
                }
                const help = document.createElement('p');
                help.className = 'hint';
                help.textContent = spec.about;
                wrap.append(help);
                group.append(wrap);
                input.addEventListener('input', () => {
                    const v = key === 'collisions' ? (input.checked ? 1 : 0) : Number(input.value);
                    app.world.params[key] = v;
                    app.tweaks[key] = v;
                    out.textContent = paramText(spec, v);
                });
            }
            host.append(group);
        }
    }

    function syncControls() {
        const w = app.world;
        $('preset').value = w.scenario in SCENARIOS ? w.scenario : 'random';
        $('preset-about').textContent = (SCENARIOS[$('preset').value] || {}).about || '';
        $('seed').value = w.seed;
        for (const spec of PARAM_SPECS) {
            const input = $(`p-${spec.key}`);
            const v = w.params[spec.key];
            if (spec.key === 'collisions') input.checked = !!v;
            else input.value = String(v);
            $(`p-${spec.key}-out`).textContent = paramText(spec, v);
        }
        const speed = SPEEDS[app.speedIndex];
        $('speed-out').textContent = app.fastest ? 'max' : `${speed}×`;
        $('speed-out').title = app.fastest ? 'As many steps as fit in each frame' : `${speed} steps per frame`;
        $('slower').disabled = app.speedIndex === 0;
        $('faster').disabled = app.speedIndex === SPEEDS.length - 1;
        $('pause').textContent = app.paused ? 'Resume' : 'Pause';
        $('step').disabled = !app.paused;
        $('fastest').setAttribute('aria-pressed', String(app.fastest));
        $('norender').setAttribute('aria-pressed', String(app.renderOff));
        $('norender').textContent = app.renderOff ? 'Render on' : 'Render off';
        const mode = TRACKING_MODES.find((m) => m[0] === app.tracking);
        $('tracking').value = app.tracking;
        $('tracking-about').textContent = mode ? mode[2] : '';
        for (const t of TOOLS) {
            const button = $(`tool-${t}`);
            button.setAttribute('aria-checked', String(app.tool === t));
            button.tabIndex = app.tool === t ? 0 : -1;
        }
        canvas.dataset.tool = app.tool;
    }

    function setSpeed(index) {
        app.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index));
        app.fastest = false;
        syncControls();
    }

    function setPaused(paused) {
        app.paused = paused;
        syncControls();
        announce(paused ? 'Paused.' : 'Running.');
    }

    function setTracking(mode) {
        app.tracking = mode;
        app.frames = 0;
        syncControls();
    }

    function setTool(tool) {
        app.tool = tool;
        app.view.draft = null;
        syncControls();
    }

    function setRenderOff(off) {
        app.renderOff = off;
        syncControls();
        if (!off) app.render();
    }

    function setupControls() {
        for (const [name, s] of Object.entries(SCENARIOS)) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = s.label;
            $('preset').append(option);
        }
        for (const [name, c] of Object.entries(CHARTS)) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = c.title;
            $('chart-kind').append(option);
        }
        for (const [value, label] of TRACKING_MODES) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            $('tracking').append(option);
        }
        for (const name of SWIMBOT_NAMES) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            $('named').append(option);
        }
        $('named-about').textContent = SWIMBOTS[SWIMBOT_NAMES[0]].about;
        $('named').addEventListener('change', () => {
            $('named-about').textContent = SWIMBOTS[$('named').value].about;
        });
        setupTweak();

        $('pause').addEventListener('click', () => setPaused(!app.paused));
        $('step').addEventListener('click', () => app.advance(1));
        $('slower').addEventListener('click', () => setSpeed(app.speedIndex - 1));
        $('faster').addEventListener('click', () => setSpeed(app.speedIndex + 1));
        $('fastest').addEventListener('click', () => {
            app.fastest = !app.fastest;
            syncControls();
        });
        $('norender').addEventListener('click', () => setRenderOff(!app.renderOff));

        $('preset').addEventListener('change', () => {
            $('preset-about').textContent = SCENARIOS[$('preset').value].about;
        });
        $('new-pool').addEventListener('click', () => {
            const seed = $('seed').value.trim() || GP.freshSeed();
            app.newPool($('preset').value, seed);
        });
        $('save-pool').addEventListener('click', savePool);
        $('load-pool').addEventListener('click', () => $('pool-file').click());
        $('pool-file').addEventListener('change', (e) => GP.readJsonFile(e.target, loadPool, (m) => setStatus(`Could not load: ${m}`, true)));

        $('defaults').addEventListener('click', () => {
            for (const spec of PARAM_SPECS) {
                app.world.params[spec.key] = DEFAULT_PARAMS[spec.key];
            }
            app.tweaks = {};
            syncControls();
        });

        $('tracking').addEventListener('change', (e) => setTracking(e.target.value));
        $('show-marks').addEventListener('change', (e) => {
            app.view.showMarks = e.target.checked;
        });
        $('show-goals').addEventListener('change', (e) => {
            app.view.showGoals = e.target.checked;
        });
        $('show-flashes').addEventListener('change', (e) => {
            app.view.flashes = e.target.checked;
        });
        $('trails').addEventListener('change', (e) => {
            app.view.trails = e.target.value;
        });

        $('mutate').addEventListener('click', mutateSelected);
        $('randomize').addEventListener('click', () => {
            const c = app.selected();
            if (c) app.world.randomizeCreature(c.id);
            app.inspector.refresh();
        });
        $('clone').addEventListener('click', cloneSelected);
        $('kill').addEventListener('click', killSelected);
        $('save-genome').addEventListener('click', saveGenome);
        $('add-random').addEventListener('click', () => {
            const p = viewCentre();
            app.select(app.world.addRandomCreature(p.x, p.y).id);
        });
        $('add-named').addEventListener('click', () => {
            const p = viewCentre();
            const name = $('named').value;
            const c = app.world.addRandomCreature(p.x, p.y, { genes: swimbotGenome(name) });
            app.select(c.id);
            setStatus(`Added ${name} as creature #${c.id}.`);
        });
        $('load-genome').addEventListener('click', () => $('genome-file').click());
        $('genome-file').addEventListener('change', (e) => GP.readJsonFile(e.target, loadGenome, (m) => setStatus(`Could not load: ${m}`, true)));

        $('chart-kind').addEventListener('change', () => refreshPanels(true));
        $('download-csv').addEventListener('click', () => {
            GP.download(`genepool-${app.world.scenario}-${GP.safeName(app.world.seed)}-statistics.csv`, historyCsv(app.world.history), 'text/csv');
        });
        const chart = $('chart');
        chart.addEventListener('pointermove', (e) => {
            drawChart(chart, app.world.history, $('chart-kind').value, e.clientX - chart.getBoundingClientRect().left);
        });
        chart.addEventListener('pointerleave', () => refreshPanels(true));

        const pan = (dx, dy) => () => {
            setTracking('free');
            app.camera.pan(dx, dy);
        };
        $('nav-up').addEventListener('click', pan(0, 120));
        $('nav-down').addEventListener('click', pan(0, -120));
        $('nav-left').addEventListener('click', pan(120, 0));
        $('nav-right').addEventListener('click', pan(-120, 0));
        $('nav-fit').addEventListener('click', fitPool);
        $('nav-in').addEventListener('click', () => zoomCentre(1.25));
        $('nav-out').addEventListener('click', () => zoomCentre(0.8));

        for (const t of TOOLS) {
            $(`tool-${t}`).addEventListener('click', () => setTool(t));
            $(`tool-${t}`).addEventListener('keydown', (e) => {
                const i = TOOLS.indexOf(t);
                const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : null;
                if (next === null) return;
                e.preventDefault();
                e.stopPropagation();
                setTool(TOOLS[(next + TOOLS.length) % TOOLS.length]);
                $(`tool-${app.tool}`).focus();
            });
        }

        const help = $('help');
        $('help-open').addEventListener('click', () => openHelp());
        help.addEventListener('click', (e) => {
            if (e.target === help) help.close();
        });
        setupInfo();
    }

    function openHelp() {
        const help = $('help');
        if (typeof help.showModal === 'function') {
            if (!help.open) help.showModal();
        } else {
            help.setAttribute('open', '');
        }
    }

    function setupInfo() {
        PAGES.forEach((p, i) => {
            const option = document.createElement('option');
            option.value = String(i);
            option.textContent = `${i + 1}. ${p.title}`;
            $('info-page').append(option);
        });
        const show = (i) => {
            i = Math.max(0, Math.min(PAGES.length - 1, i));
            $('info-page').value = String(i);
            const body = $('info-body');
            body.innerHTML = PAGES[i].html;     // static text of this program (info.js), no user input
            const h = document.createElement('h3');
            h.textContent = PAGES[i].title;
            body.prepend(h);
            body.scrollTop = 0;
            $('info-prev').disabled = i === 0;
            $('info-next').disabled = i === PAGES.length - 1;
            store('genepool-info', String(i));
        };
        $('info-page').addEventListener('change', (e) => show(Number(e.target.value)));
        $('info-prev').addEventListener('click', () => show(Number($('info-page').value) - 1));
        $('info-next').addEventListener('click', () => show(Number($('info-page').value) + 1));
        const saved = Number(store('genepool-info'));
        show(Number.isInteger(saved) ? saved : 0);
    }

    function fitPool() {
        setTracking('free');
        app.camera.fit(app.world, app.renderer.width, app.renderer.height);
    }

    function zoomCentre(factor) {
        const r = app.renderer;
        app.camera.zoomAt(factor, r.width / 2, r.height / 2, r.width, r.height);
    }

    function viewCentre() {
        const w = app.world;
        return { x: w.clampX(app.camera.x), y: w.clampY(app.camera.y) };
    }

    // ----- actions on the selected creature -----

    function mutateSelected() {
        const c = app.selected();
        if (c) app.world.mutateCreature(c.id);
        app.inspector.refresh();
    }

    function cloneSelected() {
        const c = app.selected();
        if (c) app.select(app.world.cloneCreature(c.id).id);
    }

    function killSelected() {
        const c = app.selected();
        if (c) app.world.removeCreature(c.id);
        app.select(null);
    }

    // ----- mouse, touch and keyboard -----

    function worldPoint(e) {
        const r = app.renderer;
        return app.camera.toWorld(e.offsetX, e.offsetY, r.width, r.height);
    }

    function inPool(p) {
        const w = app.world.params;
        return p.x >= 0 && p.y >= 0 && p.x <= w.width && p.y <= w.height;
    }

    function useTool(p, drag) {
        const w = app.world;
        if (!inPool(p)) return;
        if (app.tool === 'creature' && !drag) {
            app.select(w.addRandomCreature(p.x, p.y).id);
        } else if (app.tool === 'food' && w.food.length < 20000) {
            const spread = drag ? 6 : 0;
            w.addFood(w.clampX(p.x + (spread ? w.rng.range(-spread, spread) : 0)), w.clampY(p.y + (spread ? w.rng.range(-spread, spread) : 0)));
        } else if (app.tool === 'erase' && !drag) {
            w.removeWallNear(p.x, p.y, 14 / app.camera.zoom + 4);
        }
    }

    function setupPointer() {
        const pointers = new Map();
        let press = null;     // the pointer that selects, draws or drags
        let pinch = null;

        const startPinch = () => {
            const [a, b] = [...pointers.values()];
            pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        };

        canvas.addEventListener('pointerdown', (e) => {
            canvas.focus({ preventScroll: true });
            pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
            canvas.setPointerCapture(e.pointerId);
            if (pointers.size === 2) {
                press = null;
                app.view.draft = null;
                startPinch();
                return;
            }
            const panOnly = e.button === 1 || (e.button === 0 && app.tool === 'select');
            press = { id: e.pointerId, x: e.offsetX, y: e.offsetY, dragging: false, pan: panOnly, tool: app.tool, last: null };
            if (e.button === 1) e.preventDefault();
            if (!press.pan && app.tool === 'wall') {
                const p = worldPoint(e);
                app.view.draft = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
            }
            if (!press.pan && app.tool === 'food') useTool(worldPoint(e), false);
        });

        canvas.addEventListener('pointermove', (e) => {
            const known = pointers.get(e.pointerId);
            if (!known) return;
            known.x = e.offsetX;
            known.y = e.offsetY;
            if (pointers.size === 2 && pinch) {
                const [a, b] = [...pointers.values()];
                const dist = Math.hypot(a.x - b.x, a.y - b.y);
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                setTracking('free');
                app.camera.pan(mx - pinch.mx, my - pinch.my);
                if (pinch.dist > 0 && dist > 0) {
                    const r = app.renderer;
                    app.camera.zoomAt(dist / pinch.dist, mx, my, r.width, r.height);
                }
                pinch.dist = dist;
                pinch.mx = mx;
                pinch.my = my;
                return;
            }
            if (!press || press.id !== e.pointerId) return;
            const dx = e.offsetX - press.x;
            const dy = e.offsetY - press.y;
            if (!press.dragging && Math.hypot(dx, dy) < 4) return;
            if (press.pan) {
                if (!press.dragging) {
                    press.dragging = true;
                    canvas.classList.add('dragging');
                    setTracking('free');
                }
                app.camera.pan(dx, dy);
                press.x = e.offsetX;
                press.y = e.offsetY;
                return;
            }
            press.dragging = true;
            const p = worldPoint(e);
            if (press.tool === 'wall' && app.view.draft) {
                const d = app.view.draft;
                d.x2 = p.x;
                d.y2 = p.y;
                if (e.shiftKey) {
                    const step = Math.PI / 12;
                    const a = Math.round(Math.atan2(d.y2 - d.y1, d.x2 - d.x1) / step) * step;
                    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
                    d.x2 = d.x1 + len * Math.cos(a);
                    d.y2 = d.y1 + len * Math.sin(a);
                }
            } else if (press.tool === 'food') {
                useTool(p, true);
            }
        });

        const end = (e, cancelled) => {
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = null;
            if (!press || press.id !== e.pointerId) return;
            const p = worldPoint(e);
            if (!cancelled) {
                if (press.tool === 'select' && !press.dragging) {
                    const c = app.renderer.pick(app.world, app.camera, e.offsetX, e.offsetY);
                    app.select(c ? c.id : null);
                } else if (press.tool === 'wall' && app.view.draft) {
                    const d = app.view.draft;
                    if (app.world.addWall(d.x1, d.y1, d.x2, d.y2)) setStatus('Wall added.');
                } else if (press.tool === 'creature' || press.tool === 'erase') {
                    useTool(p, false);
                }
            }
            app.view.draft = null;
            press = null;
            canvas.classList.remove('dragging');
        };
        canvas.addEventListener('pointerup', (e) => end(e, false));
        canvas.addEventListener('pointercancel', (e) => end(e, true));
        canvas.addEventListener('dblclick', (e) => {
            if (app.tool !== 'select') return;
            const p = worldPoint(e);
            if (inPool(p)) app.select(app.world.addRandomCreature(p.x, p.y).id);
        });
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            setTracking('free');
            const r = app.renderer;
            app.camera.zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY, r.width, r.height);
        }, { passive: false });
        canvas.addEventListener('contextmenu', (e) => e.preventDefault());

        window.addEventListener('keydown', (e) => {
            const tag = e.target && e.target.tagName;
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.target && e.target.closest && e.target.closest('dialog')) return;
            if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
            const step = 80;
            const keys = {
                ' ': () => setPaused(!app.paused),
                '.': () => app.paused && app.advance(1),
                '[': () => setSpeed(app.speedIndex - 1),
                ']': () => setSpeed(app.speedIndex + 1),
                r: () => setRenderOff(!app.renderOff),
                ArrowUp: () => app.camera.pan(0, step),
                ArrowDown: () => app.camera.pan(0, -step),
                ArrowLeft: () => app.camera.pan(step, 0),
                ArrowRight: () => app.camera.pan(-step, 0),
                '+': () => zoomCentre(1.25),
                '=': () => zoomCentre(1.25),
                '-': () => zoomCentre(0.8),
                f: fitPool,
                m: mutateSelected,
                k: killSelected,
                c: cloneSelected,
                '?': openHelp,
                h: openHelp,
                Escape: () => app.select(null),
            };
            TOOLS.forEach((t, i) => {
                keys[String(i + 1)] = () => setTool(t);
            });
            const action = keys[e.key] || keys[e.key.toLowerCase()];
            if (!action) return;
            if (e.key.startsWith('Arrow')) setTracking('free');
            e.preventDefault();
            action();
        });
    }

    // ----- files -----

    function savePool() {
        const w = app.world;
        GP.download(`genepool-${w.scenario}-${GP.safeName(w.seed)}-step${w.time}.json`, JSON.stringify(w.toJSON()));
        setStatus(`Saved the pool at step ${w.time}.`);
    }

    function loadPool(data, name) {
        const w = World.fromJSON(data);
        app.install(w);
        setStatus(`Loaded ${name}: ${w.creatures.length} creatures at step ${w.time}.`);
    }

    function saveGenome() {
        const c = app.selected();
        if (!c) return;
        GP.download(`genepool-creature-${c.id}.json`, JSON.stringify({
            format: GENOME_FORMAT, version: GENOME_VERSION, genes: GP.toHex(c.genes), generation: c.generation,
        }, null, 1));
        setStatus(`Saved the genome of creature ${c.id}.`);
    }

    function loadGenome(data, name) {
        const g = validateGenome(data);
        const p = viewCentre();
        const c = app.world.addRandomCreature(p.x, p.y, { genes: GP.fromHex(g.genes), generation: g.generation });
        app.select(c.id);
        setStatus(`Added creature ${c.id} from ${name}.`);
    }

    // ----- panels -----

    function drawHud() {
        const w = app.world;
        const r = app.rate;
        const speed = app.paused ? 'paused' : `${r.steps_s.toFixed(0)} steps/s, ${r.fps.toFixed(0)} fps`;
        $('hud').textContent = `step ${w.time}   creatures ${w.creatures.length}   food ${w.food.length}   ${speed}${app.renderOff ? '   rendering off' : ''}`;
    }

    function refreshPanels(force = false) {
        const w = app.world;
        if (!w) return;
        if (app.tab === 'graph') {
            $('chart-text').textContent = drawChart($('chart'), w.history, $('chart-kind').value);
            const k = w.counts;
            let deepest = 0;
            for (const c of w.creatures) if (c.generation > deepest) deepest = c.generation;
            $('counts').textContent = `born ${k.births} · died ${k.deaths} · refused ${k.refusals} · collisions ${k.collisions} · deepest generation ${deepest}`;
        }
        if (app.tab === 'swimbot' || app.tab === 'pool' || force) {
            if (app.selected() === null && app.view.selectedId !== null) app.view.selectedId = null;
            app.inspector.refresh();
        }
    }

    // ----- following -----

    function track() {
        const mode = app.tracking;
        if (mode === 'free') return;
        const w = app.world;
        if (mode === 'busiest') {
            const spot = GP.busiest(w);
            if (spot) app.camera.follow(spot.x, spot.y, 0.05);
            return;
        }
        if (mode === 'lovers') {
            if (app.frames % 20 === 0) {
                const pair = GP.lovers(w);
                if (pair) {
                    app.pair = pair.map((c) => c.id);
                    if (!app.pair.includes(app.view.selectedId)) app.select(app.pair[0]);
                }
            }
            const ids = app.pair || [];
            const live = ids.map((id) => w.creatureById.get(id)).filter(Boolean);
            if (live.length) {
                app.camera.follow(live.reduce((s, c) => s + c.body.x, 0) / live.length, live.reduce((s, c) => s + c.body.y, 0) / live.length);
            }
            return;
        }
        if (mode !== 'selected' && app.frames % 60 === 0) {
            const leader = GP.leader(w, mode);
            if (leader && leader.id !== app.view.selectedId) app.select(leader.id);
        }
        const c = app.selected();
        if (c) app.camera.follow(c.body.x, c.body.y);
    }

    // ----- the animation loop -----

    function frame() {
        const w = app.world;
        if (!app.paused) {
            let n = 0;
            if (app.fastest) {
                const until = performance.now() + FASTEST_MS;
                do {
                    w.step();
                    n++;
                } while (performance.now() < until);
            } else {
                app.carry += SPEEDS[app.speedIndex];
                n = Math.floor(app.carry);
                app.carry -= n;
                for (let i = 0; i < n; i++) w.step();
            }
            app.rate.steps += n;
        }
        app.rate.frames++;
        const now = performance.now();
        if (now - app.rate.since >= 1000) {
            app.rate.steps_s = (1000 * app.rate.steps) / (now - app.rate.since);
            app.rate.fps = (1000 * app.rate.frames) / (now - app.rate.since);
            app.rate.steps = 0;
            app.rate.frames = 0;
            app.rate.since = now;
        }
        track();
        app.render();
        if (app.frames % 15 === 0) refreshPanels();
        app.frames++;
        if (hostHidden) {
            looping = false;
            return;
        }
        requestAnimationFrame(frame);
    }

    // Embedded: the host page tells when the demo is scrolled out of sight; the loop stops until it returns.
    let hostHidden = false;
    let looping = true;
    window.addEventListener('message', (event) => {
        const data = event.data;
        if ((event.origin !== location.origin && event.origin !== 'null') || !data || data.type !== 'docs-demo') return;
        hostHidden = data.visible === false;
        if (!hostHidden && !looping) {
            looping = true;
            app.rate.since = performance.now();
            requestAnimationFrame(frame);
        }
    });

    // ----- start -----

    app.inspector = new GP.Inspector({
        $,
        world: () => app.world,
        selected: () => app.selected(),
        select: (id) => app.select(id),
        setGenes: (genes) => {
            const c = app.selected();
            if (c) app.world.setGenes(c.id, genes);
        },
        setStatus,
    });
    setupControls();
    setupTabs();
    setupPointer();
    selectTab(store('genepool-tab') || 'pool');
    const preset = resolvePreset(query.get('preset')) || 'random';
    const seed = (query.get('seed') || GP.freshSeed()).slice(0, 200);
    app.install(createWorld(preset, seed));
    setStatus(`Seed "${seed}". The same seed, preset and ecosystem settings repeat the same run.`);
    window.addEventListener('resize', () => app.render());
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => app.render()).observe(canvas);
    requestAnimationFrame(frame);
})();
