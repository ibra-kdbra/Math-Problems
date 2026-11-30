package physarum

import (
	"image/png"
	"math"
	"math/rand"
	"os"
	"path/filepath"
	"testing"
)

func TestDirection(t *testing.T) {
	rnd := rand.New(rand.NewSource(1))
	cases := []struct {
		name    string
		C, L, R float32
		want    float32
	}{
		{"centre strongest", 3, 1, 2, 0},
		{"left weaker than right", 2, 1, 3, 1},
		{"right weaker than left", 2, 3, 1, -1},
		{"all equal", 1, 1, 1, 0},
	}
	for _, c := range cases {
		if got := direction(rnd, c.C, c.L, c.R); got != c.want {
			t.Errorf("%s: direction(C=%v, L=%v, R=%v) = %v, want %v", c.name, c.C, c.L, c.R, got, c.want)
		}
	}

	// When the centre is weaker than both sides the turn is random: both
	// directions must occur, and nothing else.
	seen := map[float32]int{}
	for i := 0; i < 1000; i++ {
		seen[direction(rnd, 0, 1, 2)]++
	}
	if len(seen) != 2 || seen[-1] == 0 || seen[1] == 0 {
		t.Errorf("centre weakest: got turns %v, want both -1 and +1", seen)
	}
}

func TestGridIndexWraps(t *testing.T) {
	g := NewGrid(4, 4)
	cases := []struct {
		x, y float32
		want int
	}{
		{0, 0, 0},
		{3.9, 0, 3},
		{-0.5, -0.5, 15},
		{4.2, 0, 0},
		{0, 4.2, 0},
		{1.5, 2.5, 2*4 + 1},
	}
	for _, c := range cases {
		if got := g.Index(c.x, c.y); got != c.want {
			t.Errorf("Index(%v, %v) = %d, want %d", c.x, c.y, got, c.want)
		}
	}
}

func TestShift(t *testing.T) {
	cases := []struct{ x, size, want float32 }{
		{-0.1, 10, 9.9},
		{10, 10, 0},
		{10.5, 10, 0.5},
		{5, 10, 5},
		{0, 10, 0},
	}
	for _, c := range cases {
		if got := Shift(c.x, c.size); math.Abs(float64(got-c.want)) > 1e-5 {
			t.Errorf("Shift(%v, %v) = %v, want %v", c.x, c.size, got, c.want)
		}
	}
	// -1e-9 + 64 rounds to exactly 64 in float32; the result must still be
	// inside [0, size).
	if got := Shift(-1e-9, 64); got < 0 || got >= 64 {
		t.Errorf("Shift(-1e-9, 64) = %v, want a value in [0, 64)", got)
	}
}

func TestIsPowerOfTwo(t *testing.T) {
	cases := map[int]bool{0: false, -4: false, 1: true, 2: true, 3: false, 1000: false, 1024: true}
	for x, want := range cases {
		if got := IsPowerOfTwo(x); got != want {
			t.Errorf("IsPowerOfTwo(%d) = %v, want %v", x, got, want)
		}
	}
}

func TestModelStepKeepsParticlesInside(t *testing.T) {
	const w, h = 64, 32
	configs := RandomConfigs(3)
	table := RandomAttractionTable(len(configs))
	model := NewModel(w, h, 3000, 1, 2, 1, configs, table)
	n := len(model.Particles)
	if n != 3000 {
		t.Fatalf("got %d particles, want 3000", n)
	}
	for i := 0; i < 50; i++ {
		model.Step()
	}
	if len(model.Particles) != n {
		t.Fatalf("particle count changed from %d to %d", n, len(model.Particles))
	}
	if model.Iteration != 50 {
		t.Errorf("Iteration = %d, want 50", model.Iteration)
	}
	for i, p := range model.Particles {
		if p.X < 0 || p.X >= w || p.Y < 0 || p.Y >= h {
			t.Fatalf("particle %d at (%v, %v) is outside [0, %d) x [0, %d)", i, p.X, p.Y, w, h)
		}
		if int(p.C) >= len(configs) {
			t.Fatalf("particle %d has species %d, want < %d", i, p.C, len(configs))
		}
	}
	for c, data := range model.Data() {
		if len(data) != w*h {
			t.Fatalf("grid %d has %d cells, want %d", c, len(data), w*h)
		}
	}
}

func TestOneWritesPNG(t *testing.T) {
	model := NewModel(64, 64, 2000, 1, 2, 1, RandomConfigs(2), RandomAttractionTable(2))
	path := filepath.Join(t.TempDir(), "out.png")
	if err := one(model, 20, path); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	im, err := png.Decode(f)
	if err != nil {
		t.Fatalf("output is not a PNG: %v", err)
	}
	if b := im.Bounds(); b.Dx() != 64 || b.Dy() != 64 {
		t.Errorf("image is %dx%d, want 64x64", b.Dx(), b.Dy())
	}
}

func TestOneReportsSaveError(t *testing.T) {
	model := NewModel(16, 16, 100, 1, 2, 1, RandomConfigs(1), RandomAttractionTable(1))
	path := filepath.Join(t.TempDir(), "missing-dir", "out.png")
	if err := one(model, 1, path); err == nil {
		t.Fatal("one() returned nil although the PNG could not be written")
	}
}

func TestCheckWritable(t *testing.T) {
	dir := t.TempDir()
	if err := checkWritable(dir); err != nil {
		t.Fatalf("checkWritable(%s) = %v, want nil", dir, err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 0 {
		t.Errorf("checkWritable left %d file(s) behind", len(entries))
	}
	if err := checkWritable(filepath.Join(dir, "missing-dir")); err == nil {
		t.Error("checkWritable on a missing directory returned nil")
	}
}
