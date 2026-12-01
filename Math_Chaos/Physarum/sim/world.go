package sim

import (
	"math"
	"math/rand/v2"
	"runtime"
	"sync"
)

// chunkSize is the number of agents updated by one task. Every chunk has its own random number
// generator, so a run depends only on the seed, not on how many goroutines execute it.
const chunkSize = 1 << 14

// World is a running simulation.
type World struct {
	cfg  Config
	w, h int

	trails []Field    // deposited trail, one map per species
	sensed []Field    // what each species senses: a weighted sum of the trails
	tmp    Field      // scratch map for the diffusion passes
	scale  []float32  // per species: 1 / steady-state mean of its trail
	rules  []steering // per species, precomputed from Config.Species

	// Agents, structure-of-arrays. (HeadX, HeadY) is the unit heading vector. The agents of species
	// s occupy the index range [first[s], first[s+1]).
	PosX, PosY, HeadX, HeadY []float32
	first                    []int

	chunks  []chunk
	Steps   int // time steps since the last reset
	workers int
}

type chunk struct {
	species int
	lo, hi  int
	rng     xorshift
}

// steering holds the per-species constants of the agent update.
type steering struct {
	cosSensor, sinSensor float32 // rotation to the side sensors
	cosTurn, sinTurn     float32 // rotation of one turn
	reach, step          float32 // sensor distance and step length
}

// New validates the configuration and places the agents.
func New(cfg Config) (*World, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	cfg = cfg.Clone()
	k := len(cfg.Species)
	w := &World{cfg: cfg, w: cfg.Width, h: cfg.Height, workers: runtime.GOMAXPROCS(0)}
	w.trails = make([]Field, k)
	w.sensed = make([]Field, k)
	for s := range k {
		w.trails[s] = NewField(w.w, w.h)
		w.sensed[s] = NewField(w.w, w.h)
	}
	w.tmp = NewField(w.w, w.h)

	// Agents are split as evenly as possible between the species.
	w.first = make([]int, k+1)
	for s := 0; s <= k; s++ {
		w.first[s] = s * cfg.Agents / k
	}
	n := cfg.Agents
	w.PosX, w.PosY, w.HeadX, w.HeadY = make([]float32, n), make([]float32, n), make([]float32, n), make([]float32, n)

	w.rules = make([]steering, k)
	w.scale = make([]float32, k)
	for s, sp := range cfg.Species {
		sa, ta := sp.SenseAngle*math.Pi/180, sp.TurnAngle*math.Pi/180
		w.rules[s] = steering{
			cosSensor: float32(math.Cos(sa)), sinSensor: float32(math.Sin(sa)),
			cosTurn: float32(math.Cos(ta)), sinTurn: float32(math.Sin(ta)),
			reach: float32(sp.SenseReach), step: float32(sp.Speed),
		}
		// Every step a species adds one unit per agent, then the map is multiplied by decay d.
		// The total therefore tends to d n / (1 - d); dividing by its mean per cell makes the
		// coupling weights independent of agent counts and decay rates.
		count := float64(w.first[s+1] - w.first[s])
		mean := sp.Decay * count / (1 - sp.Decay) / float64(w.w*w.h)
		w.scale[s] = float32(1 / mean)
	}
	w.Reset()
	return w, nil
}

// Config returns a copy of the configuration.
func (w *World) Config() Config { return w.cfg.Clone() }

// Species returns the number of species.
func (w *World) Species() int { return len(w.cfg.Species) }

// Trail returns the trail map of species s (shared, not a copy).
func (w *World) Trail(s int) Field { return w.trails[s] }

// MeanTrail returns the mean value that the trail of species s reaches in the steady state
// (agents x decay / (1 - decay) per cell on average): a natural unit for painting trail.
func (w *World) MeanTrail(s int) float32 { return 1 / w.scale[s] }

// SpeciesRange returns the agent indices [lo, hi) of species s.
func (w *World) SpeciesRange(s int) (lo, hi int) { return w.first[s], w.first[s+1] }

// SetWorkers sets the number of goroutines used per step (at least 1).
func (w *World) SetWorkers(n int) { w.workers = max(1, n) }

// Reseed changes the seed and resets the world: same model, new random agent placement.
func (w *World) Reseed(seed uint64) {
	w.cfg.Seed = seed
	w.Reset()
}

// Reset clears the trails and places the agents again from the configured seed, with random
// headings, in the configured start layout.
func (w *World) Reset() {
	for s := range w.trails {
		clear(w.trails[s].V)
		clear(w.sensed[s].V)
	}
	w.Steps = 0
	rng := rand.New(rand.NewPCG(w.cfg.Seed, 0x5eed))
	fw, fh := float64(w.w), float64(w.h)
	cx, cy := fw/2, fh/2
	r := 0.35 * math.Min(fw, fh)
	for i := range w.PosX {
		var x, y float64
		switch w.cfg.Start {
		case StartDisc:
			// Uniform in a disc: the radius goes with the square root of a uniform number.
			rad, a := r*math.Sqrt(rng.Float64()), 2*math.Pi*rng.Float64()
			x, y = cx+rad*math.Cos(a), cy+rad*math.Sin(a)
		case StartRing:
			rad, a := r*(0.9+0.1*rng.Float64()), 2*math.Pi*rng.Float64()
			x, y = cx+rad*math.Cos(a), cy+rad*math.Sin(a)
		default:
			x, y = fw*rng.Float64(), fh*rng.Float64()
		}
		heading := 2 * math.Pi * rng.Float64()
		w.PosX[i] = wrap(float32(x), float32(w.w))
		w.PosY[i] = wrap(float32(y), float32(w.h))
		w.HeadX[i] = float32(math.Cos(heading))
		w.HeadY[i] = float32(math.Sin(heading))
	}

	w.chunks = w.chunks[:0]
	for s := range w.cfg.Species {
		for lo := w.first[s]; lo < w.first[s+1]; lo += chunkSize {
			c := chunk{species: s, lo: lo, hi: min(lo+chunkSize, w.first[s+1])}
			c.rng.seed(w.cfg.Seed, uint64(len(w.chunks)))
			w.chunks = append(w.chunks, c)
		}
	}
}

// Advance advances the model by one time step:
//
//  1. sense:   each species' sensed map is the weighted sum of all (normalised) trails;
//  2. steer:   every agent samples it ahead, ahead-left and ahead-right and turns;
//  3. move:    every agent steps forward on the torus;
//  4. deposit: every agent adds one unit to its species' trail at its new cell;
//  5. diffuse and decay: each trail is box-filtered and multiplied by its decay factor.
func (w *World) Advance() {
	w.combine()
	w.parallel(len(w.chunks), func(i int) { w.moveChunk(&w.chunks[i]) })
	w.parallel(len(w.trails), w.deposit)
	for s := range w.trails {
		w.diffuse(s)
	}
	w.Steps++
}

// parallel runs task(0..n-1) on up to w.workers goroutines and waits for all of them.
func (w *World) parallel(n int, task func(int)) {
	workers := min(w.workers, n)
	if workers <= 1 {
		for i := range n {
			task(i)
		}
		return
	}
	var wg sync.WaitGroup
	next := make(chan int, n)
	for i := range n {
		next <- i
	}
	close(next)
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range next {
				task(i)
			}
		}()
	}
	wg.Wait()
}

// bandRows is the height of the row bands that the map operations are split into. The split
// must not depend on the number of workers: the vertical filter restarts its running sums at
// each band, and a different split could change the last bits of the result.
const bandRows = 16

// rowBands splits [0, h) into bands of bandRows rows (the last one may be shorter).
func (w *World) rowBands() [][2]int {
	var bands [][2]int
	for y := 0; y < w.h; y += bandRows {
		bands = append(bands, [2]int{y, min(y+bandRows, w.h)})
	}
	return bands
}

// combine computes sensed[i] = sum_j Coupling[i][j] * scale[j] * trails[j].
func (w *World) combine() {
	k := len(w.trails)
	weights := make([][]float32, k)
	for i := range k {
		weights[i] = make([]float32, k)
		for j := range k {
			weights[i][j] = float32(w.cfg.Coupling[i][j]) * w.scale[j]
		}
	}
	bands := w.rowBands()
	w.parallel(len(bands), func(b int) {
		lo, hi := bands[b][0]*w.w, bands[b][1]*w.w
		for i := range k {
			out := w.sensed[i].V[lo:hi]
			for j := range k {
				in := w.trails[j].V[lo:hi]
				c := weights[i][j]
				if j == 0 {
					for x := range out {
						out[x] = c * in[x]
					}
				} else {
					for x := range out {
						out[x] += c * in[x]
					}
				}
			}
		}
	})
}

// moveChunk senses, steers and moves the agents of one chunk.
//
// This is the hot loop (about two thirds of a step), so it avoids calls and divisions: the sensor
// positions are brought back onto the torus with one conditional shift (a sensor is less than half
// a grid away), the three samples index the slice directly, and the turn is decided by comparisons
// whose outcome is combined without a data-dependent branch where possible. The decision is exactly
// Steer's.
func (w *World) moveChunk(c *chunk) {
	rule := w.rules[c.species]
	field := w.sensed[c.species].V
	width, height := w.w, w.h
	fw, fh := float32(width), float32(height)
	posX, posY, headX, headY := w.PosX[c.lo:c.hi], w.PosY[c.lo:c.hi], w.HeadX[c.lo:c.hi], w.HeadY[c.lo:c.hi]
	headY = headY[:len(posX)]
	headX = headX[:len(posX)]
	posY = posY[:len(posX)]
	for i := range posX {
		x, y, dx, dy := posX[i], posY[i], headX[i], headY[i]

		// Side sensor directions: the heading rotated by +/- the sensor angle.
		lx, ly := dx*rule.cosSensor-dy*rule.sinSensor, dx*rule.sinSensor+dy*rule.cosSensor
		rx, ry := dx*rule.cosSensor+dy*rule.sinSensor, -dx*rule.sinSensor+dy*rule.cosSensor
		front := field[torus(y+rule.reach*dy, fh, height)*width+torus(x+rule.reach*dx, fw, width)]
		left := field[torus(y+rule.reach*ly, fh, height)*width+torus(x+rule.reach*lx, fw, width)]
		right := field[torus(y+rule.reach*ry, fh, height)*width+torus(x+rule.reach*rx, fw, width)]

		// Steer(front, left, right, coin), inlined: +1 turn left, -1 turn right, 0 straight.
		var turn int
		if front > left && front > right {
			turn = 0
		} else if front < left && front < right {
			turn = 2*int(c.rng.next()>>63) - 1 // the coin of Steer: heads (1) turns left
		} else if left > right {
			turn = 1
		} else if right > left {
			turn = -1
		}
		switch turn {
		case 1:
			dx, dy = dx*rule.cosTurn-dy*rule.sinTurn, dx*rule.sinTurn+dy*rule.cosTurn
		case -1:
			dx, dy = dx*rule.cosTurn+dy*rule.sinTurn, -dx*rule.sinTurn+dy*rule.cosTurn
		}
		// One Newton step towards |d| = 1 stops rounding errors from accumulating.
		f := 1.5 - 0.5*(dx*dx+dy*dy)
		dx, dy = dx*f, dy*f

		posX[i] = wrap(x+rule.step*dx, fw)
		posY[i] = wrap(y+rule.step*dy, fh)
		headX[i], headY[i] = dx, dy
	}
}

// torus returns the cell of a coordinate that lies less than one grid size outside [0, size).
func torus(v, size float32, n int) int {
	if v < 0 {
		v += size
	} else if v >= size {
		v -= size
	}
	i := int(v)
	if uint(i) >= uint(n) { // v rounded up to exactly size, or an out-of-range coordinate
		i = 0
	}
	return i
}

// deposit adds one unit per agent of species s to its trail. Agents of one species are
// contiguous, so each species can be handled by its own goroutine without locking.
func (w *World) deposit(s int) {
	trail := w.trails[s].V
	for i := w.first[s]; i < w.first[s+1]; i++ {
		trail[int(w.PosY[i])*w.w+int(w.PosX[i])]++
	}
}

// diffuse applies BlurPasses separable box filters to trail s and multiplies it by its decay.
// A box filter with wrap-around preserves the total, so only the decay removes trail.
func (w *World) diffuse(s int) {
	decay := float32(w.cfg.Species[s].Decay)
	r, passes := w.cfg.BlurRadius, w.cfg.BlurPasses
	trail := w.trails[s].V
	if passes == 0 || r == 0 {
		for i := range trail {
			trail[i] *= decay
		}
		return
	}
	bands := w.rowBands()
	for p := range passes {
		scale := float32(1)
		if p == passes-1 {
			scale = decay
		}
		w.parallel(len(bands), func(b int) { boxRows(trail, w.tmp.V, w.w, bands[b][0], bands[b][1], r, 1) })
		w.parallel(len(bands), func(b int) {
			sum := make([]float64, w.w)
			boxColumns(w.tmp.V, trail, w.w, w.h, bands[b][0], bands[b][1], r, scale, sum)
		})
	}
}

// Turn decisions of Steer.
const (
	TurnRight = -1
	Straight  = 0
	TurnLeft  = 1
)

// Steer is the turning rule for the three sensor readings: keep going while the front is
// strictly the strongest, turn at random when it is strictly the weakest, and otherwise turn
// towards the stronger side (straight on when the sides are equal).
func Steer(front, left, right float32, coin func() bool) int {
	switch {
	case front > left && front > right:
		return Straight
	case front < left && front < right:
		if coin() {
			return TurnLeft
		}
		return TurnRight
	case left > right:
		return TurnLeft
	case right > left:
		return TurnRight
	}
	return Straight
}

// xorshift is a small, fast generator (xorshift64*) for the per-agent coin flips.
type xorshift struct{ s uint64 }

func (r *xorshift) seed(a, b uint64) {
	// splitmix64 of the two inputs, never zero.
	z := a*0x9e3779b97f4a7c15 + b + 0x632be59bd9b4e019
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	r.s = (z ^ (z >> 31)) | 1
}

func (r *xorshift) next() uint64 {
	r.s ^= r.s >> 12
	r.s ^= r.s << 25
	r.s ^= r.s >> 27
	return r.s * 0x2545f4914f6cdd1d
}

func (r *xorshift) coin() bool { return r.next()>>63 == 1 }

// Paint adds trail of species s inside the disc of the given radius (in cells) around (x, y), as
// if `amount` units per cell had been deposited at its centre, falling off linearly to 0 at the
// rim. It is how a pointer attracts the agents of a species. The disc wraps around the torus;
// the species and a positive radius are checked, anything else is ignored.
func (w *World) Paint(x, y, radius float64, s int, amount float32) {
	if s < 0 || s >= len(w.trails) || !(radius > 0) || !(amount > 0) || !finite(x) || !finite(y) {
		return
	}
	radius = math.Min(radius, float64(min(w.w, w.h))/2)
	trail := w.trails[s].V
	w.eachInDisc(x, y, radius, func(i int, falloff float64) { trail[i] += amount * float32(falloff) })
}

// Erase removes trail of every species inside the disc around (x, y), most at the centre and
// nothing at the rim: agents are no longer drawn to what was there, so it acts as a repeller.
func (w *World) Erase(x, y, radius float64) {
	if !(radius > 0) || !finite(x) || !finite(y) {
		return
	}
	radius = math.Min(radius, float64(min(w.w, w.h))/2)
	w.eachInDisc(x, y, radius, func(i int, falloff float64) {
		keep := float32(1 - falloff)
		for s := range w.trails {
			w.trails[s].V[i] *= keep
		}
	})
}

// eachInDisc calls fn with the index of every cell whose centre lies within radius of (x, y),
// with the linear falloff 1 - d/radius, wrapping around the torus.
func (w *World) eachInDisc(x, y, radius float64, fn func(i int, falloff float64)) {
	r := int(math.Ceil(radius))
	cx, cy := int(math.Floor(x)), int(math.Floor(y))
	for dy := -r; dy <= r; dy++ {
		for dx := -r; dx <= r; dx++ {
			d := math.Hypot(float64(cx+dx)+0.5-x, float64(cy+dy)+0.5-y)
			if d >= radius {
				continue
			}
			col, row := ((cx+dx)%w.w+w.w)%w.w, ((cy+dy)%w.h+w.h)%w.h
			fn(row*w.w+col, 1-d/radius)
		}
	}
}
