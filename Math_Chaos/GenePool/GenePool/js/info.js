// The text of the in-app information pages: what the program is, how a genome becomes a body, how bodies swim
// and collide, how creatures live and breed, and how to use every control. Pages are static HTML written for this
// program (no user input is ever inserted), shown one at a time in the Info tab.
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require);
    } else {
        const ns = (root.GenePool = root.GenePool || {});
        Object.assign(ns, factory(() => ns));
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PAGES = [
        {
            id: 'welcome', title: 'Welcome to the pool',
            html: `<p>GenePool is a small artificial world. A square pool of water holds <b>creatures</b>, each made of a few
jointed rods, and <b>food</b> that grows by itself. Nobody tells the creatures how to swim: a body and a rhythm of
joint movements are written in a short genome, and the water decides where that body goes. Creatures that
reach food and mates leave children; their children inherit a mixture of the parents' genes with a few
random changes. Over thousands of steps the population usually becomes better at swimming.</p>
<p>Use the tabs on the right: <b>Pool</b> starts and saves pools, <b>Swimbot</b> inspects and edits creatures,
<b>Tweak</b> changes the rules of the ecosystem, <b>Graph</b> plots the history and <b>Info</b> (this tab) explains
everything. Press <kbd>?</kbd> at any time for the keyboard and mouse help.</p>
<p>Click a creature to see its genes. Let the pool run for a while, then look at the graph of mean speed.</p>`,
        },
        {
            id: 'watching', title: 'How to watch a pool',
            html: `<p>A new pool starts running at once. The line at the top left of the picture gives the time in steps, the number of
creatures and food bits, and how many steps and frames per second your computer manages.</p>
<ul><li>Early on most creatures twitch and drift; many die of hunger, because a random body rarely swims well.</li>
<li>After a few thousand steps the survivors are the ones whose bodies move and who find food, and the mean speed in
the graph starts to rise.</li>
<li>Speed up with <kbd>]</kbd>, or choose <b>fastest</b>, to see long-term change; turn <b>rendering off</b> to
spend all the time on the simulation.</li>
<li>Try several seeds: every pool evolves a different answer.</li></ul>
<p>A harsh preset can die out. That is a result too: start it again with another seed.</p>`,
        },
        {
            id: 'pool', title: 'The pool and the water',
            html: `<p>The pool is a square of 1600 by 1600 units with solid edges. The water is still and has no currents;
it only resists motion (see <i>Water drag</i>). Food grows at random places, at the <i>food rate</i> in bits per
step, up to the <i>most food</i> the pool may hold.</p>
<p>Some presets divide the pool into <b>food regions</b>, where food grows only inside rectangles, and some put a
<b>wall</b> into the water. Walls are solid for bodies and for sight: a creature cannot see food or a mate through
a wall, and a wall stops the flow of genes between the two sides.</p>
<p>You can draw your own walls with the wall tool (see <i>Mouse tools</i>).</p>`,
        },
        {
            id: 'creatures', title: 'Creatures',
            html: `<p>A creature is a <b>tree of rigid rods</b> joined at nodes. The first rod runs from the root to the head, where
the mouth is; every other rod hangs from a node and swings about it. The rods have a length, a width and
a colour. A body has between 2 and 16 rods.</p>
<p>A creature also has an energy store, an age, a goal (food, a mate or nothing), a record of children and a
generation number: founders are generation 0, a child is one deeper than its deeper parent.</p>
<p>The yellow dot (<i>show mouth and genital</i>) marks the mouth at the head; the pink dot marks the genital at the
root, where newborns appear.</p>`,
        },
        {
            id: 'genome', title: 'The genome',
            html: `<p>A genome is a list of 92 <b>genes</b>, each a whole number from 0 to 255 (one byte). A gene maps linearly to a
range: a gene that decodes to the range [<i>a</i>, <i>b</i>] has the value <i>a</i> + (<i>b</i> &minus; <i>a</i>)&middot;<i>g</i>/255 for byte <i>g</i>.</p>
<p>Twelve <b>global genes</b> describe the whole creature: how many segment blocks are used, the stroke period and
skew, two hues, lightness, thickness, and the mate-choice and steering genes. Then come ten <b>segment blocks</b> of
eight genes, one per rod: where it attaches, length, width, rest angle, amplitude, phase, turn and flags.</p>
<p>Blocks beyond the segment count stay in the genome but are not used; a mutation of the count gene can switch them on
later, so old information is kept silently. Open the Swimbot tab and the gene table to see every gene with its decoded value.</p>`,
        },
        {
            id: 'development', title: 'From genes to a body',
            html: `<p>Development reads the genes and builds the body:</p>
<ol><li>Segment 0 runs from the root to the head and defines the body's direction.</li>
<li>Each later block is a rod that hangs from a node. If its <i>attach</i> gene is below 128 it continues from the
end of the previous rod; from 128 up it starts a branch at the root, the head or the end of an earlier rod.</li>
<li>The <i>flags</i> gene picks the rod's colour (one of two hues) and, from 192 up, adds a <b>mirror twin</b> on the
mirror-image node, so bodies can be bilaterally symmetric.</li></ol>
<p>The head (segment 0) has no joint, so its attach, rest, amplitude, phase and turn genes are free. The attach gene
of block 0 is used as the <b>diet</b>.</p>
<p>Each rod has mass <i>m</i> = <i>L</i>&middot;<i>W</i> (length times width) and a moment of inertia <i>J</i> = <i>m</i><i>L</i><sup>2</sup>/12 about its middle.</p>`,
        },
        {
            id: 'strokes', title: 'Joints and strokes',
            html: `<p>Every joint moves rhythmically. The angle of rod <i>i</i>, measured from the rod it hangs from, is</p>
<p class="math">&theta;<sub>i</sub>(<i>t</i>) = <i>s</i><sub>i</sub> ( &theta;<sub>0,i</sub> + <i>A</i><sub>i</sub> <i>w</i>(&omega;<i>t</i> + &phi;<sub>i</sub>) ) + &tau;<sub>i</sub> <i>u</i>,
&nbsp; <i>w</i>(&psi;) = sin(&psi; + <i>a</i> sin &psi;).</p>
<p>&theta;<sub>0</sub> is the rest angle, <i>A</i> the amplitude, &phi; the phase, &omega; = 2&pi;/<i>T</i> the common stroke
frequency, <i>s</i> = &plusmn;1 the side (mirror twins swing the other way) and &tau;<i>u</i> the extra bend when the creature
turns (<i>u</i> is the turning command between &minus;1 and 1).</p>
<p>The <b>skew</b> <i>a</i> makes the stroke quicker one way than the other. A travelling wave down a chain of rods
(phases that grow along the chain) or a two-part leg whose knee lags the hip give a stroke that is not simply a
back-and-forth, and that is what pushes a body through water.</p>`,
        },
        {
            id: 'swimming', title: 'How a body swims',
            html: `<p>The <b>shape</b> of a body at each moment is fixed by its joint angles; the water decides where the body goes.
The muscles are internal, so they can change neither the total momentum nor the total angular momentum of the creature.
Writing <b>P</b> for linear momentum, <i>S</i> for angular momentum about the centre of mass, <i>M</i> for the mass and <i>I</i> for the
moment of inertia:</p>
<p class="math"><b>V</b> = <b>P</b>/<i>M</i>, &nbsp; &Omega; = (<i>S</i> &minus; <i>S</i><sub>shape</sub>)/<i>I</i>.</p>
<p><i>S</i><sub>shape</sub> is the angular momentum of the limbs moving in the body frame. Only the water changes <b>P</b> and
<i>S</i>: each step it adds the force and torque of the drag on every rod. Out of water a creature cannot move its centre of
mass however it wriggles (it can still turn, like a falling cat).</p>`,
        },
        {
            id: 'drag', title: 'Water drag',
            html: `<p>Each rod feels <b>resistive-force</b> drag: with unit tangent <b>t</b> and normal <b>n</b>, a rod of length <i>L</i>
moving with velocity <b>v</b> and spinning at rate &alpha;&#775; feels</p>
<p class="math"><b>F</b> = &minus;<i>L</i> ( <i>k</i><sub>t</sub> (<b>v</b>&middot;<b>t</b>) <b>t</b> + <i>k</i><sub>n</sub> (<b>v</b>&middot;<b>n</b>) <b>n</b> ),
&nbsp; <i>T</i> = &minus;<i>k</i><sub>n</sub> &alpha;&#775; <i>L</i><sup>3</sup>/12.</p>
<p>Sideways motion meets about ten times the resistance of lengthwise motion (<i>k</i><sub>n</sub> = 0.25, <i>k</i><sub>t</sub> = 0.025). That
difference is what lets an undulating or kicking body push itself forward: the rod moving sideways pushes against the water
harder than the rod gliding along it. The power lost to the water is never negative.</p>
<p>A purely reciprocal motion (a single flapping hinge) gets almost nowhere; you can test this by editing a creature's amplitudes.</p>`,
        },
        {
            id: 'collisions', title: 'Collisions',
            html: `<p>Bodies are solid. Every rod is a <b>capsule</b>: its segment thickened by half its width. Two bodies touch when
the distance between two of their rods is smaller than the sum of the radii; the same holds between a rod and a
wall or the edge of the pool. Whole bodies collide, limbs included, not just their centres.</p>
<p>A body whose shape is prescribed answers a push <b>J</b> at a point <b>r</b> from its centre of mass only through its two
momenta: <b>P</b> grows by <b>J</b> and <i>S</i> by <b>r</b> &times; <b>J</b>. The program applies equal and opposite
impulses with a restitution <i>e</i> (the share of the approach speed that comes back) and Coulomb friction &mu;, so the total
momentum and angular momentum of two colliding bodies are conserved exactly; the energy lost is counted. Overlap that the
strokes cause is removed by moving the bodies apart.</p>
<p>To keep this fast a grid finds bodies that might touch, so the cost grows with the number of creatures and not with
its square. You can switch collisions off in the Tweak tab.</p>`,
        },
        {
            id: 'energy', title: 'Energy and food',
            html: `<p>Everything a creature does costs energy: each step it pays a small <b>living cost</b> proportional to its mass and a
<b>swimming cost</b> proportional to the work it does against the water. Food bits hold energy (40 by default); a creature that
reaches a bit with its mouth eats it. A creature that is full (150) stops eating. It dies when its energy runs
out, or of old age.</p>
<p>Energy is never created or lost unaccounted. The books balance at every step:</p>
<p class="math">creatures + food + metabolised + lost at death + wasted = injected + grown.</p>
<p>"Injected" is the energy of creatures you or a preset put in, "grown" that of all food, and "wasted" the part of a meal
a creature cannot digest.</p>`,
        },
        {
            id: 'diet', title: 'Food kinds and diet',
            html: `<p>With one kind of food (the default) every creature digests every bit. In the Tweak tab you can raise the
<i>food kinds</i> to 2, 3 or 4. Each bit then has a kind, and each creature has a <b>diet gene</b> (the attach gene of
block 0) that says which kind it digests best.</p>
<p>With <i>K</i> kinds, kind <i>k</i> sits at position <i>k</i>/(<i>K</i>&minus;1) between 0 and 1 and a creature of diet <i>d</i> digests it with efficiency
max(0, 1 &minus; (<i>K</i>&minus;1)&middot;|<i>d</i> &minus; <i>k</i>/(<i>K</i>&minus;1)|). Creatures ignore food they digest worse than 20 %, and the undigested part of a
meal is booked as waste. The preset <b>Two menus</b> puts one kind in each half of the pool and lets evolution sort out who eats what.</p>`,
        },
        {
            id: 'senses', title: 'Senses and steering',
            html: `<p>A creature looks around every eight steps within its <i>sight</i> radius (320 units; walls block the view).
It wants, in order: a <b>mate</b>, if it is ready; else <b>food</b>, the nearest bit it can digest, unless it is full; else it wanders.</p>
<p>Steering has two parts. <b>Run and tumble</b>: the creature keeps its turning bias while its averaged velocity points
towards the goal, and draws a new random bias now and then when it does not. This finds targets whatever the body plan,
even for creatures that swim tail first. Then the <b>steering gene</b> adds a homing term proportional to the angle between the
head and the goal, and the turning command follows the result smoothly. Negative gains suit tail-first swimmers.</p>`,
        },
        {
            id: 'mating', title: 'Choosing a mate',
            html: `<p>A creature is <b>ready</b> when it is mature (1000 steps old), rested (1000 steps since it last mated) and has enough
energy: more than half the birth energy plus 10, and more than its <i>libido</i> gene asks for.</p>
<p>A ready creature rates every ready creature in sight by its own mate preference, drops those below its
<i>choosiness</i>, and goes for the one with the best rating/(1 + <i>d</i>/100), where <i>d</i> is the distance. If that creature is free and likes the
suitor too, it swims back. Mating happens when the two bodies touch (the gap between them is at most the <i>mating reach</i>) and the
chosen mate, also ready, rates the suitor at least as high as its own choosiness. Otherwise the suitor is <b>refused</b> and
leaves that mate alone for 600 steps.</p>`,
        },
        {
            id: 'preferences', title: 'Mate preferences',
            html: `<p>The preference gene picks one of seven tastes. A rating lies between 0 and 1:</p>
<ul><li><b>anyone</b>: 1.</li>
<li><b>colour</b>: 1 &minus; &Delta;<i>h</i>/180, where &Delta;<i>h</i> is the hue distance (degrees) between the candidate's head and the preferred hue.</li>
<li><b>long</b> and <b>short</b>: the candidate's total rod length over 200, or one minus that.</li>
<li><b>lively</b>: mean joint amplitude times the stroke frequency, over 0.08.</li>
<li><b>alike</b>: 1 &minus; <i>d</i>/0.4 with the genome distance <i>d</i> (mean gene difference over 255); unrelated genomes are about one third apart.</li>
<li><b>fast</b>: the candidate's averaged speed over 0.3.</li></ul>
<p>The Graph tab can show how many creatures hold each taste. Tastes spread because creatures that choose well have children
that are both preferred and good at choosing.</p>`,
        },
        {
            id: 'reproduction', title: 'Reproduction',
            html: `<p>The child's genome is a <b>crossover</b> of the parents' genomes: it starts reading from a random parent and
switches to the other with probability 1/12 before each gene, so it inherits runs of about 12 genes from each.
Then each gene <b>mutates</b> with the mutation rate (2 % by default): half the time by a step of 1 to 16 up or down, half the time
to a fresh random byte.</p>
<p>Each parent gives half the birth energy (60 in total). The child appears at the suitor's genital, one generation deeper than
its deeper parent, and both parents rest. Births stop while the pool holds as many creatures as <i>most creatures</i> allows.</p>`,
        },
        {
            id: 'natural', title: 'Natural selection',
            html: `<p>Natural selection acts through food and energy. A body that cannot swim does not reach food and starves before it
reaches maturity; one that swims too wastefully pays more than it gains. Only creatures that live long enough and are
fed enough get to mate, so the genes of good swimmers are copied into the next generation more often.</p>
<p>You can see it work: the mean speed in the graph climbs, the mean generation grows, and the diversity of the genomes first
drops as a successful family spreads. Try the <b>Food race</b> preset to make speed a matter of survival.</p>`,
        },
        {
            id: 'sexual', title: 'Sexual selection',
            html: `<p>Mate choice is itself evolving. If creatures prefer a colour, creatures of that colour get more children, and the colour
spreads even if it does nothing for swimming. If they prefer fast mates, speed is selected twice, by food and by
attraction.</p>
<p>Preference genes are inherited together with the traits they like, so a preference and its trait can reinforce each other.
Watch the <i>preferences</i> chart together with the colour of the creatures in the pool.</p>`,
        },
        {
            id: 'speciation', title: 'Gene flow and speciation',
            html: `<p>Two populations stay different only if their genes do not mix. The preset <b>Genetic barrier</b> puts a wall across
the pool: nothing, not even sight, passes, so the two halves evolve apart. <b>Speciation</b> starts two founder populations that
prefer look-alikes on two food patches with empty water between them.</p>
<p>Draw a wall of your own while a pool runs and watch the two sides diverge, or open a gap in it and see them mix again.
Compare the mean genome distance between creatures on the two sides with the diversity chart.</p>`,
        },
        {
            id: 'presets', title: 'The presets',
            html: `<dl><dt>Random</dt><dd>200 random creatures all over the pool, food everywhere.</dd>
<dt>Neighbourhoods</dt><dd>six families, each 26 mutated copies of one founder, in six places.</dd>
<dt>Froggies</dt><dd>150 variants of a hand-made frog.</dd>
<dt>Speciation</dt><dd>two founder populations that prefer look-alikes on two food patches.</dd>
<dt>Food race</dt><dd>200 creatures on the left among food that grows mostly on the right.</dd>
<dt>Big bang</dt><dd>200 creatures packed in a disc in the middle; collisions matter.</dd>
<dt>Genetic barrier</dt><dd>a wall splits the pool; 80 creatures on each side.</dd>
<dt>Two menus</dt><dd>two food kinds, one in each half, and creatures with opposite diets.</dd>
<dt>Empty</dt><dd>only food; add creatures yourself.</dd></dl>
<p>Founders get random ages up to 30 % of the life span so that they do not all die together. Harsh presets can die out.</p>`,
        },
        {
            id: 'swimbots', title: 'Named swimbots',
            html: `<p>The Swimbot tab can add ready-made creatures, each designed by hand to show one way of swimming:</p>
<dl><dt>Darwin</dt><dd>a frog with kicking legs.</dd>
<dt>Wallace</dt><dd>an eel with a travelling wave.</dd>
<dt>Mendel</dt><dd>a butterfly swimmer with two flapping fins.</dd>
<dt>Turing</dt><dd>a striped snake.</dd>
<dt>Margulis</dt><dd>a flagellate with two beating tails.</dd>
<dt>Wilson</dt><dd>an insect with three pairs of paddling legs.</dd>
<dt>Dawkins</dt><dd>a tadpole.</dd>
<dt>Dennett</dt><dd>a jelly with a quick closing stroke and a slow recovery.</dd></dl>
<p>Add one, open its gene table, and change a single gene to see what it does. They also make good founders for your own experiments.</p>`,
        },
        {
            id: 'camera', title: 'Camera and tracking',
            html: `<p>Drag the water to pan, use the wheel (or pinch on a touch screen) to zoom around the pointer, press <kbd>F</kbd> to
see the whole pool. <b>Camera</b> in the Pool tab can follow:</p>
<ul><li>the <b>busiest group</b> of creatures (autotracking),</li><li>the <b>selected</b> creature,</li>
<li>a pair that is <b>courting each other</b> (mutual love),</li><li>the most prolific parent,</li>
<li>the creature that makes the most of its energy (<b>most efficient</b>),</li><li>the oldest creature that has no children (<b>oldest virgin</b>),</li>
<li>the biggest eater (<b>glutton</b>), the fastest swimmer, or the oldest.</li></ul>
<p>Panning or zooming by hand returns the camera to free mode. The followed creature is selected so that you can read its genes.</p>`,
        },
        {
            id: 'tools', title: 'Mouse tools',
            html: `<p>The tool buttons at the bottom of the picture decide what a click or drag does:</p>
<dl><dt>Select</dt><dd>click a creature to select it, click empty water to deselect; double-click adds a random creature.</dd>
<dt>Creature</dt><dd>click to add a random creature.</dd>
<dt>Food</dt><dd>click or drag to scatter food (it counts as grown energy).</dd>
<dt>Wall</dt><dd>drag to draw a wall (hold <kbd>Shift</kbd> to snap to 15 degrees).</dd>
<dt>Erase</dt><dd>click a wall to remove it.</dd></dl>
<p>Keys <kbd>1</kbd> to <kbd>5</kbd> choose the tool. Dragging with the middle mouse button, or with two fingers, always pans.</p>`,
        },
        {
            id: 'editor', title: 'The creature panel and genome editor',
            html: `<p>The Swimbot tab shows the selected creature: a large picture, its family, age, energy, body, stroke, speed, taste,
current goal and genome. The buttons act on it: <b>Mutate</b> (10 % of its genes), <b>Randomize</b> (a new random genome),
<b>Clone</b>, <b>Kill</b>, <b>Save genome</b>.</p>
<p>Under <b>Genes</b> every one of the 92 genes has a slider, its decoded meaning and its help text. Moving a slider changes the living creature
at once, so you can see how a single gene changes the body. You can also paste a genome as 184 hexadecimal digits.
Genes of unused blocks are dimmed; they take effect once the segment count grows.</p>`,
        },
        {
            id: 'family', title: 'Family trees',
            html: `<p>The Pool tab draws the <b>family tree</b> of the selected creature: its parents above, their parents above them, up to five
generations, and its descendants below. Each node is coloured with the creature's hue; a ring marks creatures that are alive, a
cross those that died. Click a living node to select that creature.</p>
<p>The records are kept for every creature that has lived, up to a limit; in a very long run the oldest ancestors are forgotten and the tree ends
there. A saved pool keeps eight generations of ancestors of the living creatures.</p>`,
        },
        {
            id: 'tweak', title: 'Tweaking the ecosystem',
            html: `<p>The Tweak tab changes the rules while the pool runs: how fast food grows and how much energy it holds, the life span, the
birth and start energy, sight and mouth reach, the costs of living and swimming, the drag coefficients, the number of food kinds, and
collisions with their bounciness and friction. Changes apply at once and carry over to the next new pool; <b>Defaults</b> restores them.</p>
<p>Some experiments: lower the food rate to make life hard; raise the mutation rate to see variety explode; make the water thick (high
drag) to see which bodies still move; switch collisions off and see the Big bang preset turn into a cloud.</p>`,
        },
        {
            id: 'stats', title: 'Statistics',
            html: `<p>Every 50 steps (less often in a very long run) the pool records the number of creatures and food bits, the mean energy, speed,
generation, number of segments, age, the genetic diversity and the share of each mate preference. The Graph tab plots one at a time; hover or touch the graph for
exact values; <b>Download CSV</b> saves the data for a spreadsheet.</p>
<p>Under the graph: births, deaths, refused courtships, collisions and the deepest generation so far.</p>`,
        },
        {
            id: 'files', title: 'Saving and loading',
            html: `<p><b>Save pool</b> downloads the whole state as a JSON file: the seed, the random generator, all parameters, walls, food, creatures
with their bodies, the energy ledger and the statistics. <b>Load pool</b> restores it exactly: the run continues as if it had never stopped.</p>
<p><b>Save genome</b> writes one creature's genes; <b>Load genome</b> adds such a creature in the middle of the view.</p>
<p>Files are checked before use: the program accepts only files of its own format and size and rejects values that are out of range, so
a damaged or hand-edited file produces an error message instead of a broken pool.</p>`,
        },
        {
            id: 'repeat', title: 'Reproducible runs and scripting',
            html: `<p>All randomness comes from one seeded generator. The same seed, preset, ecosystem settings and interventions repeat the same
run step for step, whatever the camera, speed or frame rate. The address of the page can carry <code>?seed=text</code>,
<code>&amp;preset=name</code> and <code>&amp;paused=1</code>.</p>
<p>In the browser console the object <code>genepool</code> offers the running world (<code>genepool.world</code>), <code>advance(n)</code> to run
steps now, <code>newPool(preset, seed)</code> and <code>select(id)</code>. The simulation files also run in Node.js, which the tests use.</p>`,
        },
    ];

    return { PAGES };
});
