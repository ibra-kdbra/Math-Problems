// The Swimbot tab and the family tree: the selected creature's facts, its picture, and the gene table in which
// every gene can be changed on the living creature. All text comes from the program's own values and is set
// with textContent, never as HTML.
(function () {
    'use strict';
    const GP = window.GenePool;
    const { describeGenome } = GP;

    function el(tag, className, text) {
        const e = document.createElement(tag);
        if (className) e.className = className;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    function swatch(hue, lightness) {
        const s = el('span', 'swatch');
        s.style.background = `hsl(${hue.toFixed(0)},65%,${lightness.toFixed(0)}%)`;
        s.title = `hue ${hue.toFixed(0)} degrees`;
        return s;
    }

    class Inspector {
        // host: { $(id), world(), selected(), select(id), setStatus(text, error) }
        constructor(host) {
            this.host = host;
            this.$ = host.$;
            this.shownId = null;
            this.shownHex = '';
            this.geneRows = [];
            this.familyHits = [];
            this.familyKey = '';
            this.buildGeneTable();
            this.$('family').addEventListener('click', (e) => this.clickFamily(e));
            this.$('apply-hex').addEventListener('click', () => this.applyHex());
        }

        // ----- the creature facts -----

        refresh() {
            const c = this.host.selected();
            for (const id of ['mutate', 'randomize', 'clone', 'kill', 'save-genome', 'apply-hex']) this.$(id).disabled = !c;
            const box = this.$('creature-info');
            box.replaceChildren();
            GP.drawPreview(this.$('preview'), c);
            if (!c) {
                box.append(el('p', 'hint', 'Click a creature to select it.'));
                this.shownId = null;
                this.refreshGenes(null);
                this.refreshFamily(null);
                return;
            }
            const p = c.plan;
            const w = this.host.world();
            const goal = !c.goal ? 'wandering' : c.goal.kind === 'mate' ? `courting #${c.goal.id}` : 'looking for food';
            const table = el('table');
            const row = (name, ...values) => {
                const tr = el('tr');
                tr.append(el('th', null, name));
                const td = el('td');
                for (const v of values) td.append(typeof v === 'string' ? document.createTextNode(v) : v);
                tr.append(td);
                table.append(tr);
            };
            row('creature', `#${c.id}, generation ${c.generation}`);
            row('parents', c.parents ? c.parents.map((id) => `#${id}`).join(' and ') : 'none (founder)');
            row('age', `${Math.round(c.age)} steps of ${w.params.maxAge}`);
            row('energy', c.energy.toFixed(1));
            row('body', `${p.segments} rods, length ${p.size.toFixed(0)}, mass ${p.totalMass.toFixed(0)}`);
            row('colours', swatch(p.hueA, p.lightness), swatch(p.hueB, p.lightness));
            row('stroke', `period ${p.period.toFixed(0)} steps, skew ${p.skew.toFixed(2)}`);
            row('speed', `${c.cruise.toFixed(3)} units/step`);
            row('children', String(c.children));
            row('food eaten', `${c.eaten}`);
            if (w.params.foodKinds > 1) row('diet', `${p.diet.toFixed(2)} (food kinds 0 to ${w.params.foodKinds - 1})`);
            row('prefers', ...(p.preference === 'colour' ? [swatch(p.preferredHue, 55), 'colour'] : [p.preference]),
                `, choosiness ${p.choosiness.toFixed(2)}`);
            row('doing', goal);
            box.append(table);
            this.refreshGenes(c);
            this.refreshFamily(c);
        }

        // ----- the gene table -----

        buildGeneTable() {
            const host = this.$('gene-table');
            host.replaceChildren();
            const rows = describeGenome(new Uint8Array(92).fill(128));
            let details = null;
            let group = null;
            for (const r of rows) {
                if (r.group !== group) {
                    group = r.group;
                    details = el('details');
                    details.open = group === 'Whole body';
                    details.append(el('summary', null, group));
                    host.append(details);
                }
                const line = el('div', 'gene');
                const label = el('label', null, r.name);
                const id = `gene-${r.index}`;
                label.htmlFor = id;
                const input = el('input');
                input.type = 'range';
                input.min = '0';
                input.max = '255';
                input.step = '1';
                input.id = id;
                input.title = r.help;
                input.setAttribute('aria-label', `gene ${r.index}, ${r.group}, ${r.name}`);
                const value = el('output', 'num');
                const text = el('span', 'decoded');
                line.append(label, input, value, text);
                details.append(line);
                input.addEventListener('input', () => this.editGene(r.index, Number(input.value)));
                this.geneRows.push({ index: r.index, line, input, value, text });
            }
        }

        refreshGenes(c) {
            const hexField = this.$('genome-hex');
            if (!c) {
                this.shownId = null;
                this.shownHex = '';
                hexField.value = '';
                for (const g of this.geneRows) {
                    g.input.disabled = true;
                    g.line.classList.add('unused');
                }
                return;
            }
            const hex = GP.toHex(c.genes);
            if (c.id === this.shownId && hex === this.shownHex) return;
            this.shownId = c.id;
            this.shownHex = hex;
            if (document.activeElement !== hexField) hexField.value = hex;
            const info = describeGenome(c.genes);
            for (const g of this.geneRows) {
                const r = info[g.index];
                g.input.disabled = false;
                if (document.activeElement !== g.input) g.input.value = String(r.value);
                g.value.textContent = String(r.value);
                g.text.textContent = r.text;
                g.line.classList.toggle('unused', !r.used);
            }
        }

        editGene(index, value) {
            const c = this.host.selected();
            if (!c) return;
            const genes = c.genes.slice();
            genes[index] = value;
            this.host.setGenes(genes);
            this.shownHex = '';
            this.refresh();
        }

        applyHex() {
            const c = this.host.selected();
            if (!c) return;
            try {
                this.host.setGenes(GP.fromHex(this.$('genome-hex').value.trim()));
                this.shownHex = '';
                this.host.setStatus(`Gave creature ${c.id} a new genome.`);
                this.refresh();
            } catch (err) {
                this.host.setStatus(err.message, true);
            }
        }

        // ----- the family tree -----

        refreshFamily(c) {
            const canvas = this.$('family');
            const w = this.host.world();
            const key = c ? `${c.id}:${w.lineage.records.size}:${w.creatures.length}:${canvas.clientWidth}` : '';
            if (key === this.familyKey && c) return;
            this.familyKey = key;
            this.$('family-hint').hidden = !!c;
            canvas.hidden = !c;
            if (!c) {
                this.familyHits = [];
                return;
            }
            this.familyHits = GP.drawFamily(canvas, w.lineage, c.id, (id) => w.creatureById.has(id));
        }

        clickFamily(e) {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            let best = null;
            let bestD = 14;
            for (const h of this.familyHits) {
                const d = Math.hypot(h.x - x, h.y - y);
                if (d < bestD) {
                    bestD = d;
                    best = h;
                }
            }
            if (best) this.host.select(best.id);
        }
    }

    GP.Inspector = Inspector;
})();
