package main

import (
	"testing"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/pkg/physarum"
)

func TestPresetsAreUsable(t *testing.T) {
	if len(Presets) == 0 {
		t.Fatal("no presets")
	}
	for _, name := range PresetNames() {
		p := Presets[name]
		n := len(p.Configs)
		if n == 0 {
			t.Errorf("%s: no species", name)
			continue
		}
		if len(p.AttractionTable) != n {
			t.Errorf("%s: attraction table has %d rows for %d species", name, len(p.AttractionTable), n)
			continue
		}
		for i, row := range p.AttractionTable {
			if len(row) != n {
				t.Errorf("%s: row %d has %d entries, want %d", name, i, len(row), n)
			}
			if row[i] != 1 {
				t.Errorf("%s: species %d attraction to itself is %v, want 1", name, i, row[i])
			}
		}
		for i, c := range p.Configs {
			if c.StepDistance <= 0 || c.DepositionAmount <= 0 || c.DecayFactor <= 0 {
				t.Errorf("%s: species %d has a non-positive step, deposit or decay: %+v", name, i, c)
			}
		}
		// A small model must run with the preset.
		model := physarum.NewModel(64, 64, 1000, 1, 2, 1, p.Configs, p.AttractionTable)
		model.Step()
	}
}

func TestRepulsionTable(t *testing.T) {
	got := repulsionTable(0.5, 2)
	want := [][]float32{{1, -0.5}, {-2, 1}}
	for i := range want {
		for j := range want[i] {
			if got[i][j] != want[i][j] {
				t.Fatalf("repulsionTable(0.5, 2) = %v, want %v", got, want)
			}
		}
	}
}
