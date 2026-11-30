package main

import (
	"sort"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/pkg/physarum"
)

// Preset is a fixed set of species with the attraction table that couples
// their trail maps. Select one with `viewer -preset <name>`.
type Preset struct {
	Configs         []physarum.Config
	AttractionTable [][]float32
}

// Presets are parameter sets found while exploring random models. Upstream
// kept them as commented-out code written for older versions of Config, which
// also had a per-species population share and a single RepulsionFactor per
// species. Here every species gets the same share of particles (the recorded
// shares were equal within each preset) and the repulsion factors are turned
// into the equivalent attraction table by repulsionTable. Angles are in
// radians. The model has changed slightly since the presets were recorded, so
// the patterns can differ from the originals.
var Presets = map[string]Preset{
	"cyclones": {
		Configs: []physarum.Config{
			{SensorAngle: 0.87946403, SensorDistance: 42.838207, RotationAngle: 0.97047323, StepDistance: 2.8447638, DepositionAmount: 5, DecayFactor: 0.29681},
			{SensorAngle: 1.7357124, SensorDistance: 17.430664, RotationAngle: 0.30490428, StepDistance: 2.1706762, DepositionAmount: 5, DecayFactor: 0.27878627},
		},
		AttractionTable: repulsionTable(1.4512, 0.46232897),
	},
	"dunes": {
		Configs: []physarum.Config{
			{SensorAngle: 0.99931663, SensorDistance: 44.21652, RotationAngle: 1.9704952, StepDistance: 1.4215798, DepositionAmount: 5, DecayFactor: 0.1580779},
			{SensorAngle: 1.9694986, SensorDistance: 1.294038, RotationAngle: 0.5384646, StepDistance: 1.1613986, DepositionAmount: 5, DecayFactor: 0.21102181},
		},
		AttractionTable: repulsionTable(0.7574965, 1.5123861),
	},
	"dot-grid": {
		Configs: []physarum.Config{
			{SensorAngle: 1.3433642, SensorDistance: 49.39263, RotationAngle: 0.91616887, StepDistance: 0.69644034, DepositionAmount: 5, DecayFactor: 0.17888786},
			{SensorAngle: 0.0856143, SensorDistance: 1.6695175, RotationAngle: 1.8827246, StepDistance: 2.3155663, DepositionAmount: 5, DecayFactor: 0.14249614},
			{SensorAngle: 0.7959472, SensorDistance: 33.977413, RotationAngle: 0.5246451, StepDistance: 2.2891424, DepositionAmount: 5, DecayFactor: 0.22549233},
		},
		AttractionTable: repulsionTable(0.2036435, 0.0026361942, 1.4248871),
	},
	"untitled": {
		Configs: []physarum.Config{
			{SensorAngle: 1.7433162, SensorDistance: 56.586433, RotationAngle: 0.45428953, StepDistance: 0.78228176, DepositionAmount: 5, DecayFactor: 0.19172272},
			{SensorAngle: 1.8340914, SensorDistance: 1.6538872, RotationAngle: 1.4098115, StepDistance: 1.6714363, DepositionAmount: 5, DecayFactor: 0.17746642},
			{SensorAngle: 0.0049473564, SensorDistance: 13.269191, RotationAngle: 0.033447478, StepDistance: 1.0102618, DepositionAmount: 5, DecayFactor: 0.2197167},
			{SensorAngle: 0.37645763, SensorDistance: 31.045816, RotationAngle: 0.81319964, StepDistance: 2.5322618, DepositionAmount: 5, DecayFactor: 0.10834738},
			{SensorAngle: 0.7355474, SensorDistance: 14.832715, RotationAngle: 0.2641479, StepDistance: 0.8953786, DepositionAmount: 5, DecayFactor: 0.14977153},
		},
		AttractionTable: repulsionTable(1.6682954, 1.491355, 1.6166985, 1.5170672, 0.14632958),
	},
	"cool": {
		Configs: []physarum.Config{
			{SensorAngle: 1.4107815, SensorDistance: 61.27741, RotationAngle: 0.49201587, StepDistance: 1.3007548, DepositionAmount: 5, DecayFactor: 0.49895996},
			{SensorAngle: 1.1534524, SensorDistance: 13.299458, RotationAngle: 0.48315683, StepDistance: 1.8219115, DepositionAmount: 5, DecayFactor: 0.41845483},
			{SensorAngle: 0.31089303, SensorDistance: 60.62575, RotationAngle: 1.0241486, StepDistance: 0.39942655, DepositionAmount: 5, DecayFactor: 0.4576149},
			{SensorAngle: 0.40245488, SensorDistance: 27.844227, RotationAngle: 1.9592205, StepDistance: 0.5504824, DepositionAmount: 5, DecayFactor: 0.19568197},
			{SensorAngle: 1.227412, SensorDistance: 1.7987814, RotationAngle: 0.39546785, StepDistance: 1.2640203, DepositionAmount: 5, DecayFactor: 0.14201605},
		},
		AttractionTable: repulsionTable(1.0823951, 0.4055887, 0.24079543, 1.1694417, 0.77068233),
	},
}

// repulsionTable builds the attraction table that matches the old model, in
// which species i sensed its own trail minus factors[i] times every other
// species' trail.
func repulsionTable(factors ...float32) [][]float32 {
	table := make([][]float32, len(factors))
	for i, f := range factors {
		table[i] = make([]float32, len(factors))
		for j := range table[i] {
			if i == j {
				table[i][j] = 1
			} else {
				table[i][j] = -f
			}
		}
	}
	return table
}

// PresetNames returns the preset names in alphabetical order.
func PresetNames() []string {
	names := make([]string, 0, len(Presets))
	for name := range Presets {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}
