// Package sim simulates multi-species Physarum transport networks: agents that sense a trail
// map, steer towards stronger trail, move and deposit, while the map diffuses and decays.
package sim

import (
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
)

// Species holds the movement rules shared by all agents of one species.
type Species struct {
	SenseAngle float64 `json:"sense_angle"` // degrees between the front sensor and each side sensor
	SenseReach float64 `json:"sense_reach"` // cells from an agent to its sensors
	TurnAngle  float64 `json:"turn_angle"`  // degrees an agent turns in one step
	Speed      float64 `json:"speed"`       // cells an agent moves in one step
	Decay      float64 `json:"decay"`       // fraction of this species' trail kept after each step
}

// Config is everything needed to reproduce a simulation.
type Config struct {
	Width      int         `json:"width"`
	Height     int         `json:"height"`
	Agents     int         `json:"agents"`
	BlurRadius int         `json:"blur_radius"` // radius of the box filter that diffuses the trails
	BlurPasses int         `json:"blur_passes"` // box filter passes per step (more passes: closer to a Gaussian)
	Start      string      `json:"start"`       // initial agent layout: "uniform", "disc" or "ring"
	Species    []Species   `json:"species"`
	Coupling   [][]float64 `json:"coupling"` // Coupling[i][j]: weight of species j's trail in what species i senses (the attraction table)
	Seed       uint64      `json:"seed"`
}

// Limits checked by Validate.
const (
	MaxSpecies = 8
	MaxSide    = 16384
	MaxAgents  = 1 << 26
)

// Start layouts.
const (
	StartUniform = "uniform"
	StartDisc    = "disc"
	StartRing    = "ring"
)

// Validate reports the first problem that would make the configuration unusable.
func (c *Config) Validate() error {
	if c.Width < 8 || c.Height < 8 || c.Width > MaxSide || c.Height > MaxSide {
		return fmt.Errorf("grid %dx%d: each side must be between 8 and %d", c.Width, c.Height, MaxSide)
	}
	if c.Agents < 1 || c.Agents > MaxAgents {
		return fmt.Errorf("%d agents: need 1 to %d", c.Agents, MaxAgents)
	}
	k := len(c.Species)
	if k < 1 || k > MaxSpecies {
		return fmt.Errorf("%d species: need 1 to %d", k, MaxSpecies)
	}
	if c.Agents < k {
		return fmt.Errorf("%d agents cannot be shared by %d species", c.Agents, k)
	}
	if c.BlurRadius < 0 || 2*c.BlurRadius+1 > min(c.Width, c.Height) || c.BlurPasses < 0 || c.BlurPasses > 8 {
		return fmt.Errorf("blur radius %d, passes %d: radius must fit the grid and passes be 0 to 8", c.BlurRadius, c.BlurPasses)
	}
	switch c.Start {
	case StartUniform, StartDisc, StartRing:
	default:
		return fmt.Errorf("start layout %q: use %q, %q or %q", c.Start, StartUniform, StartDisc, StartRing)
	}
	half := float64(min(c.Width, c.Height)) / 2
	for i, s := range c.Species {
		switch {
		case !(s.SenseReach >= 0 && s.SenseReach < half):
			return fmt.Errorf("species %d: sense reach %g must be in [0, %g)", i, s.SenseReach, half)
		case !(s.Speed > 0 && s.Speed < half):
			return fmt.Errorf("species %d: speed %g must be in (0, %g)", i, s.Speed, half)
		case !(s.Decay > 0 && s.Decay < 1):
			return fmt.Errorf("species %d: decay %g must be in (0, 1)", i, s.Decay)
		case !finite(s.SenseAngle) || !finite(s.TurnAngle):
			return fmt.Errorf("species %d: angles must be finite", i)
		}
	}
	if len(c.Coupling) != k {
		return fmt.Errorf("coupling table has %d rows for %d species", len(c.Coupling), k)
	}
	for i, row := range c.Coupling {
		if len(row) != k {
			return fmt.Errorf("coupling row %d has %d entries for %d species", i, len(row), k)
		}
		for _, v := range row {
			if !finite(v) {
				return errors.New("coupling table entries must be finite")
			}
		}
	}
	return nil
}

func finite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

// Ranges of the randomly drawn species parameters.
const (
	minSenseAngle, maxSenseAngle = 10.0, 80.0 // degrees
	minTurnAngle, maxTurnAngle   = 10.0, 80.0 // degrees
	minSenseReach, maxSenseReach = 4.0, 32.0  // cells (for a 1024-cell grid; scaled with the grid)
	minSpeed, maxSpeed           = 0.5, 2.5   // cells
	minDecay, maxDecay           = 0.80, 0.97
)

// RandomSpecies draws one species with parameters uniform in the ranges above. Distances are
// scaled by side/1024 so that a smaller grid shows the same pattern at a smaller size.
func RandomSpecies(rng *rand.Rand, side int) Species {
	scale := float64(side) / 1024
	u := func(lo, hi float64) float64 { return lo + (hi-lo)*rng.Float64() }
	return Species{
		SenseAngle: u(minSenseAngle, maxSenseAngle),
		SenseReach: math.Max(1, u(minSenseReach, maxSenseReach)*scale),
		TurnAngle:  u(minTurnAngle, maxTurnAngle),
		Speed:      math.Max(0.25, u(minSpeed, maxSpeed)*scale),
		Decay:      u(minDecay, maxDecay),
	}
}

// RandomCoupling draws a k x k table: every species follows its own trail with weight 1 and
// reacts to each other species' trail with a weight uniform in [-1, 0.25], so most pairs repel
// and a few weakly attract.
func RandomCoupling(rng *rand.Rand, k int) [][]float64 {
	table := make([][]float64, k)
	for i := range table {
		table[i] = make([]float64, k)
		for j := range table[i] {
			if i == j {
				table[i][j] = 1
			} else {
				table[i][j] = -1 + 1.25*rng.Float64()
			}
		}
	}
	return table
}

// Coupling tables for random models.
const (
	TableUniform  = "uniform"  // diagonal 1, off-diagonal uniform in [-1, 0.25] (the default)
	TableGaussian = "gaussian" // diagonal N(1, 0.25), off-diagonal N(-1, 0.25): every species follows itself and mostly avoids the others
)

// GaussianCoupling draws a k x k table with normally distributed entries: N(1, 0.25) on the
// diagonal (own trail) and N(-1, 0.25) elsewhere (other species' trails).
func GaussianCoupling(rng *rand.Rand, k int) [][]float64 {
	table := make([][]float64, k)
	for i := range table {
		table[i] = make([]float64, k)
		for j := range table[i] {
			mean := -1.0
			if i == j {
				mean = 1
			}
			table[i][j] = mean + 0.25*rng.NormFloat64()
		}
	}
	return table
}

// WithTable returns a copy of a randomly drawn model whose coupling table is replaced by one of
// the named kind, drawn from the model's seed: TableUniform keeps the table, TableGaussian draws a
// Gaussian one. An unknown kind is an error.
func (c Config) WithTable(kind string) (Config, error) {
	switch kind {
	case "", TableUniform:
		return c, nil
	case TableGaussian:
		c = c.Clone()
		c.Coupling = GaussianCoupling(rand.New(rand.NewPCG(c.Seed, 0x6a55)), len(c.Species))
		return c, nil
	}
	return c, fmt.Errorf("unknown table %q (use %q or %q)", kind, TableUniform, TableGaussian)
}

// RandomModel draws a model with the given number of species (2 to 5 at random when species
// is 0) on a width x height grid.
func RandomModel(seed uint64, width, height, agents, species int) Config {
	rng := rand.New(rand.NewPCG(seed, 0x9e3779b97f4a7c15))
	if species <= 0 {
		species = 2 + rng.IntN(4)
	}
	c := Config{
		Width: width, Height: height, Agents: agents,
		BlurRadius: 1, BlurPasses: 1,
		Start: StartUniform,
		Seed:  seed,
	}
	for range species {
		c.Species = append(c.Species, RandomSpecies(rng, min(width, height)))
	}
	c.Coupling = RandomCoupling(rng, species)
	return c
}

// Clone returns a deep copy (the slices are not shared).
func (c Config) Clone() Config {
	c.Species = append([]Species(nil), c.Species...)
	table := make([][]float64, len(c.Coupling))
	for i, row := range c.Coupling {
		table[i] = append([]float64(nil), row...)
	}
	c.Coupling = table
	return c
}
