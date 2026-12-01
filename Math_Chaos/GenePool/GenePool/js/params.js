// The parameters of the pool: defaults, the ones the user may change while it runs, and their allowed ranges.
// PARAM_SPECS drives the Tweak panel and the validation of loaded pools, so a file can never put a parameter
// outside the range the sliders offer.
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

    const DEFAULT_PARAMS = Object.freeze({
        width: 1600,           // pool size in world units
        height: 1600,
        foodRate: 0.2,         // food bits per step, on average
        foodEnergy: 40,        // energy in one food bit
        maxFood: 800,
        foodKinds: 1,          // kinds of food; with more than one, each creature digests some kinds better (diet gene)
        mutationRate: 0.02,    // chance that a gene mutates at birth
        maxPopulation: 400,
        startEnergy: 100,      // energy of a creature put into the pool
        birthEnergy: 60,       // energy of a newborn, half from each parent
        fullEnergy: 150,       // a creature with this much energy no longer eats
        maxAge: 24000,         // steps
        matureAge: 1000,
        mateCooldown: 1000,
        sightRadius: 320,
        mouthRadius: 16,
        mateReach: 12,         // two bodies mate when the gap between them is at most this
        basalCost: 0.01,       // energy per step per 1000 units of mass
        swimCost: 0.0002,      // energy per unit of work done against the water
        normalDrag: 0.25,      // k_n: sideways drag per unit length
        tangentDrag: 0.025,    // k_t: lengthwise drag per unit length
        collisions: 1,         // 1: bodies collide with each other and with the walls, 0: only the centre of mass meets walls
        restitution: 0.4,      // share of the approach speed that comes back in a collision
        friction: 0.15,        // Coulomb friction coefficient between bodies
    });

    // key, label, range, step, unit text and a one-line explanation. `live`: shown in the Tweak panel.
    const PARAM_SPECS = Object.freeze([
        { key: 'foodRate', label: 'Food rate', min: 0, max: 1, step: 0.01, unit: 'bits per step', digits: 2, about: 'How fast food grows, on average.' },
        { key: 'foodEnergy', label: 'Food energy', min: 5, max: 100, step: 1, unit: '', digits: 0, about: 'Energy in one food bit.' },
        { key: 'maxFood', label: 'Most food', min: 50, max: 2000, step: 50, unit: 'bits', digits: 0, about: 'Food stops growing at this many bits (shared by region).' },
        { key: 'foodKinds', label: 'Food kinds', min: 1, max: 4, step: 1, unit: '', digits: 0, about: 'With several kinds each creature digests some better than others (its diet gene); food it digests badly is left alone.' },
        { key: 'mutationRate', label: 'Mutation rate', min: 0, max: 0.2, step: 0.005, unit: 'per gene', digits: 3, about: 'Chance that a gene changes at birth.' },
        { key: 'maxPopulation', label: 'Most creatures', min: 20, max: 800, step: 10, unit: '', digits: 0, about: 'Births stop at this population.' },
        { key: 'maxAge', label: 'Life span', min: 2000, max: 60000, step: 1000, unit: 'steps', digits: 0, about: 'A creature dies of old age at this age.' },
        { key: 'startEnergy', label: 'Start energy', min: 20, max: 300, step: 5, unit: '', digits: 0, about: 'Energy of creatures put into the pool by a preset or by you.' },
        { key: 'birthEnergy', label: 'Birth energy', min: 20, max: 200, step: 5, unit: '', digits: 0, about: 'Energy of a newborn; each parent gives half.' },
        { key: 'fullEnergy', label: 'Full energy', min: 60, max: 400, step: 5, unit: '', digits: 0, about: 'A creature this full stops eating.' },
        { key: 'matureAge', label: 'Maturity', min: 0, max: 5000, step: 100, unit: 'steps', digits: 0, about: 'Youngest age at which a creature looks for a mate.' },
        { key: 'mateCooldown', label: 'Rest after mating', min: 0, max: 5000, step: 100, unit: 'steps', digits: 0, about: 'Steps a parent rests before it mates again.' },
        { key: 'sightRadius', label: 'Sight', min: 60, max: 800, step: 10, unit: 'units', digits: 0, about: 'How far a creature sees food and mates.' },
        { key: 'mouthRadius', label: 'Mouth reach', min: 4, max: 40, step: 1, unit: 'units', digits: 0, about: 'Food this close to the head is eaten.' },
        { key: 'mateReach', label: 'Mating reach', min: 0, max: 60, step: 1, unit: 'units', digits: 0, about: 'Largest gap between two bodies that still counts as touching.' },
        { key: 'basalCost', label: 'Living cost', min: 0, max: 0.05, step: 0.001, unit: 'per 1000 mass', digits: 3, about: 'Energy used per step, proportional to mass.' },
        { key: 'swimCost', label: 'Swimming cost', min: 0, max: 0.002, step: 0.0001, unit: 'per unit of work', digits: 4, about: 'Energy per unit of work done against the water.' },
        { key: 'normalDrag', label: 'Sideways drag', min: 0.02, max: 1, step: 0.01, unit: 'k_n', digits: 2, about: 'Water resistance to sideways motion of a rod.' },
        { key: 'tangentDrag', label: 'Lengthwise drag', min: 0.002, max: 0.5, step: 0.002, unit: 'k_t', digits: 3, about: 'Water resistance to lengthwise motion of a rod.' },
        { key: 'collisions', label: 'Collisions', min: 0, max: 1, step: 1, unit: '0 off, 1 on', digits: 0, about: 'Bodies bounce off each other and the walls (off: only the centre of mass meets a wall).' },
        { key: 'restitution', label: 'Bounciness', min: 0, max: 1, step: 0.05, unit: 'e', digits: 2, about: 'Share of the approach speed that comes back in a collision.' },
        { key: 'friction', label: 'Friction', min: 0, max: 1, step: 0.05, unit: 'mu', digits: 2, about: 'Friction between touching bodies.' },
    ]);

    const SPEC_BY_KEY = Object.freeze(Object.fromEntries(PARAM_SPECS.map((s) => [s.key, s])));
    const LIVE_PARAMS = Object.freeze(PARAM_SPECS.map((s) => s.key));
    const SIZE_LIMITS = Object.freeze({ min: 400, max: 4000 });   // allowed pool width and height

    // Clamp a value to a parameter's range (integers where the step is 1).
    function clampParam(key, value) {
        const spec = SPEC_BY_KEY[key];
        let v = Number(value);
        if (!Number.isFinite(v)) v = DEFAULT_PARAMS[key];
        if (!spec) return v;
        v = Math.min(spec.max, Math.max(spec.min, v));
        return spec.step >= 1 ? Math.round(v) : v;
    }

    return { DEFAULT_PARAMS, PARAM_SPECS, SPEC_BY_KEY, LIVE_PARAMS, SIZE_LIMITS, clampParam };
});
