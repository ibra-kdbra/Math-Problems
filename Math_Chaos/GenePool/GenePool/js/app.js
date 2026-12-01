// The page: animation loop, camera controls, panels, presets, and saving/loading files.
// window.genepool exposes the running app (world, camera, advance(n), newPool(...)) for the console and tests.
(function () {
    'use strict';
    const GP = window.GenePool;
    const { SCENARIOS, createWorld, World, DEFAULT_PARAMS, LIVE_PARAMS, Camera, Renderer, CHARTS, drawChart } = GP;

    const SPEEDS = [0.5, 1, 2, 4, 8, 16, Infinity];   // steps per frame; Infinity: as many as fit in 12 ms
    const GENOME_FORMAT = 'genepool-genome';
    const $ = (id) => document.getElementById(id);

    const query = new URLSearchParams(location.search);
    const canvas = $('pool');

    const app = {
        world: null,
        camera: new Camera(),
        renderer: new Renderer(canvas),
        view: { selectedId: null, showMouths: false, showGoals: true },
        tracking: 'free',
        paused: query.get('paused') === '1',
        speedIndex: 2,
        carry: 0,          // fractional steps owed at slow speeds
        frames: 0,
        rate: { steps: 0, since: performance.now(), value: 0 },

        newPool(preset, seed) {
            const params = {};
            for (const key of LIVE_PARAMS) params[key] = this.world ? this.world.params[key] : DEFAULT_PARAMS[key];
            this.install(createWorld(preset, seed, params));
            setStatus(`New ${SCENARIOS[preset].label.toLowerCase()} pool, seed "${seed}".`);
        },

        install(world) {
            this.world = world;
            this.view.selectedId = null;
            this.carry = 0;
            this.renderer.resize();
            this.camera.fit(world, this.renderer.width, this.renderer.height);
            syncControls();
            updateAddress();
            refreshPanels();
            this.render();
        },

        // Run n simulation steps now (whatever the pause state) and redraw.
        advance(n = 1) {
            for (let i = 0; i < n; i++) this.world.step();
            this.rate.steps += n;
            this.render();
            refreshPanels();
            return this.world.time;
        },

        selected() {
            return this.view.selectedId === null ? null : this.world.creatureById.get(this.view.selectedId) || null;
        },

        select(id) {
            this.view.selectedId = id;
            refreshCreature();
        },

        render() {
            this.renderer.draw(this.world, this.camera, this.view);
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

    // Put the seed and preset in the address so that a reload repeats the run (not possible on some file:// pages).
    function updateAddress() {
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

    // ----- controls -----

    function syncControls() {
        const w = app.world;
        $('preset').value = w.scenario in SCENARIOS ? w.scenario : 'random';
        $('preset-about').textContent = (SCENARIOS[$('preset').value] || {}).about || '';
        $('seed').value = w.seed;
        for (const key of LIVE_PARAMS) {
            $(key).value = w.params[key];
            showParam(key);
        }
        $('speed').value = app.speedIndex;
        $('speed-out').textContent = SPEEDS[app.speedIndex] === Infinity ? 'fastest' : `${SPEEDS[app.speedIndex]} steps/frame`;
        $('pause').textContent = app.paused ? 'Resume' : 'Pause';
        $('step').disabled = !app.paused;
    }

    function showParam(key) {
        const v = app.world.params[key];
        $(`${key}-out`).textContent = key === 'mutationRate' ? `${(100 * v).toFixed(1)} % per gene`
            : key === 'foodRate' ? `${v.toFixed(2)} per step` : String(v);
    }

    function setSpeed(index) {
        app.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, index));
        syncControls();
    }

    function setPaused(paused) {
        app.paused = paused;
        syncControls();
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

        $('pause').addEventListener('click', () => setPaused(!app.paused));
        $('step').addEventListener('click', () => app.advance(1));
        $('speed').addEventListener('input', (e) => setSpeed(Number(e.target.value)));
        $('preset').addEventListener('change', () => {
            $('preset-about').textContent = SCENARIOS[$('preset').value].about;
        });
        $('new-pool').addEventListener('click', () => {
            const seed = $('seed').value.trim() || GP.freshSeed();
            app.newPool($('preset').value, seed);
        });
        $('save-pool').addEventListener('click', savePool);
        $('load-pool').addEventListener('click', () => $('pool-file').click());
        $('pool-file').addEventListener('change', (e) => readFile(e.target, loadPool));

        for (const key of LIVE_PARAMS) {
            $(key).addEventListener('input', (e) => {
                app.world.params[key] = Number(e.target.value);
                showParam(key);
            });
        }
        $('defaults').addEventListener('click', () => {
            for (const key of LIVE_PARAMS) app.world.params[key] = DEFAULT_PARAMS[key];
            syncControls();
        });

        $('tracking').addEventListener('change', (e) => {
            app.tracking = e.target.value;
            app.frames = 0;
        });
        $('show-mouths').addEventListener('change', (e) => {
            app.view.showMouths = e.target.checked;
        });
        $('show-goals').addEventListener('change', (e) => {
            app.view.showGoals = e.target.checked;
        });

        $('mutate').addEventListener('click', () => {
            const c = app.selected();
            if (c) app.world.mutateCreature(c.id);
            refreshCreature();
        });
        $('clone').addEventListener('click', () => {
            const c = app.selected();
            if (c) app.select(app.world.cloneCreature(c.id).id);
        });
        $('kill').addEventListener('click', () => {
            const c = app.selected();
            if (c) app.world.removeCreature(c.id);
            app.select(null);
        });
        $('save-genome').addEventListener('click', saveGenome);
        $('add-random').addEventListener('click', () => {
            const p = viewCentre();
            app.select(app.world.addRandomCreature(p.x, p.y).id);
        });
        $('load-genome').addEventListener('click', () => $('genome-file').click());
        $('genome-file').addEventListener('change', (e) => readFile(e.target, loadGenome));
        $('chart-kind').addEventListener('change', refreshPanels);

        const pan = (dx, dy) => () => {
            app.tracking = 'free';
            $('tracking').value = 'free';
            app.camera.pan(dx, dy);
        };
        $('nav-up').addEventListener('click', pan(0, 120));
        $('nav-down').addEventListener('click', pan(0, -120));
        $('nav-left').addEventListener('click', pan(120, 0));
        $('nav-right').addEventListener('click', pan(-120, 0));
        $('nav-fit').addEventListener('click', fitPool);
        $('nav-in').addEventListener('click', () => zoomCentre(1.25));
        $('nav-out').addEventListener('click', () => zoomCentre(0.8));
    }

    function fitPool() {
        app.tracking = 'free';
        $('tracking').value = 'free';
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

    // ----- mouse, touch and keyboard -----

    function setupPointer() {
        let press = null;
        canvas.addEventListener('pointerdown', (e) => {
            press = { x: e.offsetX, y: e.offsetY, dragging: false };
            canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!press) return;
            const dx = e.offsetX - press.x;
            const dy = e.offsetY - press.y;
            if (!press.dragging && Math.hypot(dx, dy) < 4) return;
            if (!press.dragging) {
                press.dragging = true;
                canvas.classList.add('dragging');
                app.tracking = 'free';
                $('tracking').value = 'free';
            }
            app.camera.pan(dx, dy);
            press.x = e.offsetX;
            press.y = e.offsetY;
        });
        canvas.addEventListener('pointerup', (e) => {
            if (press && !press.dragging) {
                const c = app.renderer.pick(app.world, app.camera, e.offsetX, e.offsetY);
                app.select(c ? c.id : null);
            }
            press = null;
            canvas.classList.remove('dragging');
        });
        canvas.addEventListener('pointercancel', () => {
            press = null;
            canvas.classList.remove('dragging');
        });
        canvas.addEventListener('dblclick', (e) => {
            const r = app.renderer;
            const p = app.camera.toWorld(e.offsetX, e.offsetY, r.width, r.height);
            const w = app.world;
            if (p.x < 0 || p.y < 0 || p.x > w.params.width || p.y > w.params.height) return;
            app.select(w.addRandomCreature(p.x, p.y).id);
        });
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const r = app.renderer;
            app.camera.zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY, r.width, r.height);
        }, { passive: false });

        window.addEventListener('keydown', (e) => {
            const tag = e.target && e.target.tagName;
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
            const step = 80;
            const keys = {
                ' ': () => setPaused(!app.paused),
                '.': () => app.paused && app.advance(1),
                '[': () => setSpeed(app.speedIndex - 1),
                ']': () => setSpeed(app.speedIndex + 1),
                ArrowUp: () => app.camera.pan(0, step),
                ArrowDown: () => app.camera.pan(0, -step),
                ArrowLeft: () => app.camera.pan(step, 0),
                ArrowRight: () => app.camera.pan(-step, 0),
                '+': () => zoomCentre(1.25),
                '=': () => zoomCentre(1.25),
                '-': () => zoomCentre(0.8),
                f: fitPool,
                F: fitPool,
                Escape: () => app.select(null),
            };
            const action = keys[e.key];
            if (!action) return;
            if (e.key.startsWith('Arrow')) {
                app.tracking = 'free';
                $('tracking').value = 'free';
            }
            e.preventDefault();
            action();
        });
    }

    // ----- files -----

    function download(name, text) {
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    function readFile(input, use) {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        file.text().then((text) => {
            let data;
            try {
                data = JSON.parse(text);
            } catch {
                throw new Error(`${file.name} is not JSON`);
            }
            use(data, file.name);
        }).catch((err) => setStatus(`Could not load ${file.name}: ${err.message}`, true));
    }

    function savePool() {
        const w = app.world;
        const safeSeed = w.seed.replace(/[^\w-]+/g, '_').slice(0, 24);
        download(`genepool-${w.scenario}-${safeSeed}-step${w.time}.json`, JSON.stringify(w.toJSON()));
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
        download(`genepool-creature-${c.id}.json`, JSON.stringify({
            format: GENOME_FORMAT, version: 1, genes: GP.toHex(c.genes), generation: c.generation,
        }, null, 1));
        setStatus(`Saved the genome of creature ${c.id}.`);
    }

    function loadGenome(data, name) {
        if (!data || data.format !== GENOME_FORMAT) throw new Error('not a GenePool genome file');
        const genes = GP.fromHex(data.genes);
        const p = viewCentre();
        const c = app.world.addRandomCreature(p.x, p.y, { genes });
        app.select(c.id);
        setStatus(`Added creature ${c.id} from ${name}.`);
    }

    // ----- panels -----

    function drawHud() {
        const w = app.world;
        const speed = app.paused ? 'paused' : `${app.rate.value.toFixed(0)} steps/s`;
        $('hud').textContent = `step ${w.time}   creatures ${w.creatures.length}   food ${w.food.length}   ${speed}`;
    }

    function swatch(hue, lightness) {
        return `<span class="swatch" style="background:hsl(${hue.toFixed(0)},65%,${lightness.toFixed(0)}%)"></span>`;
    }

    function refreshCreature() {
        const c = app.selected();
        const none = !c;
        for (const id of ['mutate', 'clone', 'kill', 'save-genome']) $(id).disabled = none;
        const box = $('creature-info');
        if (none) {
            if (app.view.selectedId !== null) app.view.selectedId = null;
            box.innerHTML = '<p class="hint">Click a creature to select it.</p>';
            return;
        }
        const p = c.plan;
        const goal = !c.goal ? 'wandering' : c.goal.kind === 'mate' ? `courting #${c.goal.id}` : 'food';
        const preference = p.preference === 'colour'
            ? `${swatch(p.preferredHue, 55)}colour` : p.preference;
        const rows = [
            ['creature', `#${c.id}, generation ${c.generation}`],
            ['parents', c.parents ? c.parents.map((id) => `#${id}`).join(' and ') : 'none (founder)'],
            ['age', `${Math.round(c.age)} steps`],
            ['energy', c.energy.toFixed(1)],
            ['body', `${p.segments} segments, length ${p.size.toFixed(0)}`],
            ['colours', `${swatch(p.hueA, p.lightness)}${swatch(p.hueB, p.lightness)}`],
            ['stroke', `period ${p.period.toFixed(0)} steps, skew ${p.skew.toFixed(2)}`],
            ['speed', `${c.cruise.toFixed(3)} units/step`],
            ['children', String(c.children)],
            ['food eaten', String(c.eaten)],
            ['prefers', `${preference}, choosiness ${p.choosiness.toFixed(2)}`],
            ['doing', goal],
        ];
        box.innerHTML = `<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`
            + `<code title="genome (hexadecimal)">${GP.toHex(c.genes)}</code>`;
    }

    function refreshPanels() {
        const w = app.world;
        drawChart($('chart'), w.history, $('chart-kind').value);
        const k = w.counts;
        $('counts').textContent = `born ${k.births} · died ${k.deaths} · refused ${k.refusals} · `
            + `deepest generation ${w.creatures.length ? Math.max(...w.creatures.map((c) => c.generation)) : 0}`;
        refreshCreature();
    }

    // ----- the animation loop -----

    function track() {
        if (app.tracking === 'free') return;
        if (app.tracking !== 'selected' && app.frames % 60 === 0) {
            const leader = app.world.leader(app.tracking);
            if (leader && leader.id !== app.view.selectedId) app.select(leader.id);
        }
        const c = app.selected();
        if (c) app.camera.follow(c.body.x, c.body.y);
    }

    function frame() {
        const w = app.world;
        if (!app.paused) {
            const speed = SPEEDS[app.speedIndex];
            let n = 0;
            if (speed === Infinity) {
                const until = performance.now() + 12;
                do {
                    w.step();
                    n++;
                } while (performance.now() < until);
            } else {
                app.carry += speed;
                n = Math.floor(app.carry);
                app.carry -= n;
                for (let i = 0; i < n; i++) w.step();
            }
            app.rate.steps += n;
        }
        const now = performance.now();
        if (now - app.rate.since >= 1000) {
            app.rate.value = (1000 * app.rate.steps) / (now - app.rate.since);
            app.rate.steps = 0;
            app.rate.since = now;
        }
        track();
        app.render();
        if (app.frames % 15 === 0) refreshPanels();
        app.frames++;
        requestAnimationFrame(frame);
    }

    // ----- start -----

    setupControls();
    setupPointer();
    const preset = query.get('preset') in SCENARIOS ? query.get('preset') : 'random';
    const seed = query.get('seed') || GP.freshSeed();
    app.install(createWorld(preset, seed));
    setStatus(`Seed "${seed}". The same seed, preset and ecosystem settings repeat the same run.`);
    window.addEventListener('resize', () => app.render());
    requestAnimationFrame(frame);
})();
