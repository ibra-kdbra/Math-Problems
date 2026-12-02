package sim

import (
	"fmt"
	"slices"
	"strings"
)

// Preset is a hand-tuned model: species, coupling table, diffusion and start layout. Sizes
// and distances are given for a 1024-cell grid and scaled to the actual grid.
type Preset struct {
	Description string
	Species     []Species
	Coupling    [][]float64
	BlurRadius  int
	BlurPasses  int
	Start       string
	Palette     string // named palette used unless another is requested ("" or "random": a random one)
	Tone        string // tone curve name ("" for the default)
}

// Library holds the presets by name. Distances and speeds are for a 1024-cell grid at about four
// agents per cell.
var Library = map[string]Preset{
	// The five patterns below are tuned for the 1024-cell grid at four agents per cell; the first
	// four are named after what they draw.
	"cool": {
		Description: "two mildly repelling species with medium sensors: fine, curling filaments in cool blues",
		Species: []Species{
			{SenseAngle: 22.5, SenseReach: 18, TurnAngle: 45, Speed: 2, Decay: 0.5},
			{SenseAngle: 22.5, SenseReach: 18, TurnAngle: 45, Speed: 2, Decay: 0.5},
		},
		Coupling:   [][]float64{{1, -0.5}, {-0.5, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
		Palette: "cool",
	},
	"cyclones": {
		Description: "three mutually repelling species with long sensors and tiny turns: huge interlocking swirls",
		Species: []Species{
			{SenseAngle: 20, SenseReach: 44, TurnAngle: 4, Speed: 2.2, Decay: 0.97},
			{SenseAngle: 20, SenseReach: 44, TurnAngle: 4, Speed: 2.2, Decay: 0.97},
			{SenseAngle: 20, SenseReach: 44, TurnAngle: 4, Speed: 2.2, Decay: 0.97},
		},
		Coupling:   [][]float64{{1, -1, -1}, {-1, 1, -1}, {-1, -1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
		Palette: "aurora",
	},
	"dot-grid": {
		Description: "two repelling species with very wide sensors: a nearly regular lattice of dots in two colours",
		Species: []Species{
			{SenseAngle: 80, SenseReach: 10, TurnAngle: 70, Speed: 1, Decay: 0.85},
			{SenseAngle: 80, SenseReach: 10, TurnAngle: 70, Speed: 1, Decay: 0.85},
		},
		Coupling:   [][]float64{{1, -1}, {-1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
		Palette: "neon", Tone: "soft",
	},
	"dunes": {
		Description: "two repelling species with long, narrow sensors and slow turns: broad streams that flow around each other",
		Species: []Species{
			{SenseAngle: 22, SenseReach: 60, TurnAngle: 3, Speed: 2.4, Decay: 0.98},
			{SenseAngle: 22, SenseReach: 60, TurnAngle: 3, Speed: 2.4, Decay: 0.98},
		},
		Coupling:   [][]float64{{1, -1}, {-1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
		Palette: "sunset", Tone: "log",
	},
	"untitled": {
		Description: "a blue species chasing a gold one that flees: smooth gold loops over blue haze",
		Species: []Species{
			{SenseAngle: 22.5, SenseReach: 18, TurnAngle: 45, Speed: 2, Decay: 0.8},
			{SenseAngle: 30, SenseReach: 28, TurnAngle: 25, Speed: 2, Decay: 0.9},
		},
		Coupling:   [][]float64{{1, 0.5}, {-1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
		Palette: "black-gold",
	},
	"network": {
		Description: "one species: a fine polygonal transport network",
		Species:     []Species{{SenseAngle: 22.5, SenseReach: 18, TurnAngle: 45, Speed: 2, Decay: 0.5}},
		Coupling:    [][]float64{{1}},
		BlurRadius:  1, BlurPasses: 1, Start: StartUniform,
	},
	"veins": {
		Description: "one species with long, narrow sensors: large smooth cells",
		Species:     []Species{{SenseAngle: 15, SenseReach: 40, TurnAngle: 30, Speed: 4, Decay: 0.85}},
		Coupling:    [][]float64{{1}},
		BlurRadius:  1, BlurPasses: 1, Start: StartUniform,
	},
	"maze": {
		Description: "one species with wide sensors and gentle turns: a labyrinth",
		Species:     []Species{{SenseAngle: 45, SenseReach: 12, TurnAngle: 22.5, Speed: 1.4, Decay: 0.8}},
		Coupling:    [][]float64{{1}},
		BlurRadius:  1, BlurPasses: 1, Start: StartUniform,
	},
	"spots": {
		Description: "one species with very wide sensors and sharp turns: the network breaks into dots",
		Species:     []Species{{SenseAngle: 80, SenseReach: 10, TurnAngle: 70, Speed: 0.7, Decay: 0.85}},
		Coupling:    [][]float64{{1}},
		BlurRadius:  1, BlurPasses: 1, Start: StartUniform,
	},
	"whirlpools": {
		Description: "two species that repel each other: concentric rings and swirls",
		Species: []Species{
			{SenseAngle: 30, SenseReach: 40, TurnAngle: 8, Speed: 2.4, Decay: 0.97},
			{SenseAngle: 30, SenseReach: 40, TurnAngle: 8, Speed: 2.4, Decay: 0.97},
		},
		Coupling:   [][]float64{{1, -1}, {-1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
	},
	"weave": {
		Description: "three species in a cycle, each repelled by the next and drawn to the previous one",
		Species: []Species{
			{SenseAngle: 60, SenseReach: 28, TurnAngle: 10, Speed: 3, Decay: 0.95},
			{SenseAngle: 60, SenseReach: 28, TurnAngle: 10, Speed: 3, Decay: 0.95},
			{SenseAngle: 60, SenseReach: 28, TurnAngle: 10, Speed: 3, Decay: 0.95},
		},
		Coupling:   [][]float64{{1, -0.8, 0.2}, {0.2, 1, -0.8}, {-0.8, 0.2, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
	},
	"tangle": {
		Description: "four mutually repelling species with short sensors: a dense tangle",
		Species: []Species{
			{SenseAngle: 30, SenseReach: 8, TurnAngle: 40, Speed: 1, Decay: 0.85},
			{SenseAngle: 30, SenseReach: 8, TurnAngle: 40, Speed: 1, Decay: 0.85},
			{SenseAngle: 30, SenseReach: 8, TurnAngle: 40, Speed: 1, Decay: 0.85},
			{SenseAngle: 30, SenseReach: 8, TurnAngle: 40, Speed: 1, Decay: 0.85},
		},
		Coupling:   [][]float64{{1, -1, -1, -1}, {-1, 1, -1, -1}, {-1, -1, 1, -1}, {-1, -1, -1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartUniform,
	},
	"bloom": {
		Description: "a disc of two species, one chasing the other, opening outwards",
		Species: []Species{
			{SenseAngle: 25, SenseReach: 24, TurnAngle: 25, Speed: 2, Decay: 0.95},
			{SenseAngle: 25, SenseReach: 24, TurnAngle: 25, Speed: 2, Decay: 0.95},
		},
		Coupling:   [][]float64{{1, 0.5}, {-1, 1}},
		BlurRadius: 1, BlurPasses: 1, Start: StartDisc,
	},
}

// LibraryNames lists the presets in alphabetical order.
func LibraryNames() []string {
	names := make([]string, 0, len(Library))
	for name := range Library {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}

// FromLibrary builds the configuration of a named preset for a width x height grid.
func FromLibrary(name string, seed uint64, width, height, agents int) (Config, error) {
	p, ok := Library[name]
	if !ok {
		return Config{}, fmt.Errorf("unknown preset %q (presets: %s)", name, strings.Join(LibraryNames(), ", "))
	}
	scale := float64(min(width, height)) / 1024
	c := Config{
		Width: width, Height: height, Agents: agents,
		BlurRadius: p.BlurRadius, BlurPasses: p.BlurPasses,
		Start: p.Start, Seed: seed,
	}
	for _, s := range p.Species {
		s.SenseReach = max(1, s.SenseReach*scale)
		s.Speed = max(0.25, s.Speed*scale)
		c.Species = append(c.Species, s)
	}
	c.Coupling = make([][]float64, len(p.Coupling))
	for i, row := range p.Coupling {
		c.Coupling[i] = append([]float64(nil), row...)
	}
	return c, nil
}

// PresetStyle returns the palette and tone names a preset is drawn with by default (empty
// strings: a random palette, the default tone). The name must be a preset; others give "", "".
func PresetStyle(name string) (palette, tone string) {
	p := Library[name]
	return p.Palette, p.Tone
}

// NewConfig returns the named preset, or random species (2 to 5 when species is 0) when preset
// is empty, for a width x height grid with the given number of agents, validated.
func NewConfig(preset string, seed uint64, width, height, agents, species int) (Config, error) {
	var c Config
	if preset != "" {
		var err error
		if c, err = FromLibrary(preset, seed, width, height, agents); err != nil {
			return c, err
		}
	} else {
		c = RandomModel(seed, width, height, agents, species)
	}
	return c, c.Validate()
}
