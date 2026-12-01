package sim

import (
	"encoding/json"
	"image"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestSteer(t *testing.T) {
	never := func() bool { t.Fatal("coin flipped although the rule is deterministic here"); return false }
	cases := []struct {
		name               string
		front, left, right float32
		want               int
	}{
		{"front strongest", 3, 1, 2, Straight},
		{"right strongest, front in between", 2, 1, 3, TurnRight},
		{"left strongest, front in between", 2, 3, 1, TurnLeft},
		{"all equal", 1, 1, 1, Straight},
		{"front ties the left", 2, 2, 1, TurnLeft},
		{"front ties the right", 2, 1, 2, TurnRight},
	}
	for _, c := range cases {
		if got := Steer(c.front, c.left, c.right, never); got != c.want {
			t.Errorf("%s: Steer(%v, %v, %v) = %d, want %d", c.name, c.front, c.left, c.right, got, c.want)
		}
	}

	// When the front is strictly the weakest the turn is random: both directions must occur.
	rng := rand.New(rand.NewPCG(1, 2))
	coin := func() bool { return rng.IntN(2) == 0 }
	seen := map[int]int{}
	for range 1000 {
		seen[Steer(0, 1, 2, coin)]++
		seen[Steer(1, 2, 2, coin)]++
	}
	if len(seen) != 2 || seen[TurnLeft] < 800 || seen[TurnRight] < 800 {
		t.Errorf("front weakest: turns %v, want about 1000 left and 1000 right", seen)
	}
}

func TestWrapAndCellIndex(t *testing.T) {
	cases := []struct{ v, size, want float32 }{
		{-0.1, 10, 9.9}, {10, 10, 0}, {10.5, 10, 0.5}, {5, 10, 5}, {0, 10, 0},
	}
	for _, c := range cases {
		if got := wrap(c.v, c.size); math.Abs(float64(got-c.want)) > 1e-5 {
			t.Errorf("wrap(%v, %v) = %v, want %v", c.v, c.size, got, c.want)
		}
	}
	// -1e-9 + 64 rounds to exactly 64 in float32; the result must stay inside [0, 64).
	if got := wrap(-1e-9, 64); got < 0 || got >= 64 {
		t.Errorf("wrap(-1e-9, 64) = %v, want a value in [0, 64)", got)
	}
	for _, c := range []struct {
		v    float32
		n    int
		want int
	}{{0, 4, 0}, {3.9, 4, 3}, {-0.5, 4, 3}, {4.2, 4, 0}, {-3.5, 4, 0}, {7.99, 4, 3}, {-4, 4, 0}} {
		if got := cellIndex(c.v, c.n); got != c.want {
			t.Errorf("cellIndex(%v, %d) = %d, want %d", c.v, c.n, got, c.want)
		}
	}
}

// naiveBox is the textbook moving average with wrap-around, in one direction.
func naiveBox(src []float32, w, h, r int, horizontal bool, scale float32) []float32 {
	dst := make([]float32, len(src))
	for y := range h {
		for x := range w {
			var sum float64
			for k := -r; k <= r; k++ {
				if horizontal {
					sum += float64(src[y*w+((x+k)%w+w)%w])
				} else {
					sum += float64(src[((y+k)%h+h)%h*w+x])
				}
			}
			dst[y*w+x] = float32(sum * float64(scale) / float64(2*r+1))
		}
	}
	return dst
}

func TestBoxFiltersMatchNaive(t *testing.T) {
	const w, h = 13, 9
	rng := rand.New(rand.NewPCG(3, 4))
	src := make([]float32, w*h)
	for i := range src {
		src[i] = rng.Float32() * 10
	}
	for r := 0; r <= 4; r++ {
		got := make([]float32, w*h)
		boxRows(src, got, w, 0, h, r, 0.5)
		assertClose(t, "rows", r, got, naiveBox(src, w, h, r, true, 0.5))

		// The vertical filter must give the same result in one band or in several.
		sum := make([]float64, w)
		boxColumns(src, got, w, h, 0, h, r, 0.5, sum)
		assertClose(t, "columns", r, got, naiveBox(src, w, h, r, false, 0.5))
		banded := make([]float32, w*h)
		for _, band := range [][2]int{{0, 2}, {2, 3}, {3, 9}} {
			boxColumns(src, banded, w, h, band[0], band[1], r, 0.5, sum)
		}
		assertClose(t, "banded columns", r, banded, got)
	}
}

func assertClose(t *testing.T, what string, r int, got, want []float32) {
	t.Helper()
	for i := range want {
		if math.Abs(float64(got[i]-want[i])) > 1e-5 {
			t.Fatalf("%s, radius %d: cell %d is %v, want %v", what, r, i, got[i], want[i])
		}
	}
}

func smallConfig(species int, seed uint64) Config {
	return RandomModel(seed, 64, 48, 6000, species)
}

func TestStepInvariants(t *testing.T) {
	cfg := smallConfig(3, 11)
	cfg.BlurRadius, cfg.BlurPasses = 2, 2
	w, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	// Agents are shared evenly and contiguously between the species.
	for s := range 3 {
		lo, hi := w.SpeciesRange(s)
		if hi-lo != 2000 {
			t.Errorf("species %d has %d agents, want 2000", s, hi-lo)
		}
	}
	for step := 1; step <= 30; step++ {
		before := make([]float64, 3)
		for s := range 3 {
			before[s] = w.Trail(s).Sum()
		}
		w.Advance()
		// Deposit adds one unit per agent, diffusion keeps the total and decay scales it:
		// total' = decay * (total + agents).
		for s := range 3 {
			lo, hi := w.SpeciesRange(s)
			want := cfg.Species[s].Decay * (before[s] + float64(hi-lo))
			if got := w.Trail(s).Sum(); math.Abs(got-want) > 1e-4*want {
				t.Fatalf("step %d, species %d: trail total %v, want %v", step, s, got, want)
			}
		}
	}
	if w.Steps != 30 {
		t.Errorf("Steps = %d, want 30", w.Steps)
	}
	for i := range w.PosX {
		if w.PosX[i] < 0 || w.PosX[i] >= 64 || w.PosY[i] < 0 || w.PosY[i] >= 48 {
			t.Fatalf("agent %d at (%v, %v) left the 64 x 48 torus", i, w.PosX[i], w.PosY[i])
		}
		if n := math.Hypot(float64(w.HeadX[i]), float64(w.HeadY[i])); math.Abs(n-1) > 1e-4 {
			t.Fatalf("agent %d heading has length %v", i, n)
		}
	}
	for s := range 3 {
		for _, v := range w.Trail(s).V {
			if v < 0 || math.IsNaN(float64(v)) {
				t.Fatalf("trail value %v", v)
			}
		}
	}
}

// With no turning possible (all trails equal everywhere at the start) and a zero turn angle,
// agents move in straight lines: after n steps each has moved n * step along its heading.
func TestStraightMotion(t *testing.T) {
	cfg := Config{
		Width: 100, Height: 100, Agents: 50, Start: StartUniform, Seed: 5,
		Species:  []Species{{SenseAngle: 30, SenseReach: 5, TurnAngle: 0, Speed: 0.75, Decay: 0.5}},
		Coupling: [][]float64{{1}},
	}
	w, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	x0, y0 := append([]float32(nil), w.PosX...), append([]float32(nil), w.PosY...)
	dx, dy := append([]float32(nil), w.HeadX...), append([]float32(nil), w.HeadY...)
	for range 10 {
		w.Advance()
	}
	for i := range x0 {
		ex := math.Mod(float64(x0[i])+7.5*float64(dx[i])+100, 100)
		ey := math.Mod(float64(y0[i])+7.5*float64(dy[i])+100, 100)
		ddx := math.Abs(float64(w.PosX[i]) - ex)
		ddy := math.Abs(float64(w.PosY[i]) - ey)
		if math.Min(ddx, 100-ddx) > 1e-3 || math.Min(ddy, 100-ddy) > 1e-3 {
			t.Fatalf("agent %d at (%v, %v), want (%v, %v)", i, w.PosX[i], w.PosY[i], ex, ey)
		}
	}
}

// The trail map attracts: one species following its own trail concentrates it, so the trail
// becomes far less uniform than a map with the attraction switched off.
func TestSelfAttractionConcentratesTrail(t *testing.T) {
	spread := func(attraction float64) float64 {
		cfg := Config{
			Width: 128, Height: 128, Agents: 30000, BlurRadius: 1, BlurPasses: 1, Start: StartUniform, Seed: 9,
			Species:  []Species{{SenseAngle: 22.5, SenseReach: 9, TurnAngle: 45, Speed: 1, Decay: 0.9}},
			Coupling: [][]float64{{attraction}},
		}
		w, err := New(cfg)
		if err != nil {
			t.Fatal(err)
		}
		for range 150 {
			w.Advance()
		}
		// Coefficient of variation of the trail.
		f := w.Trail(0)
		mean := f.Sum() / float64(len(f.V))
		var sq float64
		for _, v := range f.V {
			sq += (float64(v) - mean) * (float64(v) - mean)
		}
		return math.Sqrt(sq/float64(len(f.V))) / mean
	}
	attract, repel := spread(1), spread(-1)
	t.Logf("trail coefficient of variation: attraction %.2f, repulsion %.2f", attract, repel)
	if attract < 2*repel || attract < 1 {
		t.Errorf("self-attraction should concentrate the trail: %.2f vs %.2f", attract, repel)
	}
}

// A run depends only on its configuration, not on the number of goroutines.
func TestDeterministicAcrossWorkerCounts(t *testing.T) {
	run := func(workers int) *World {
		w, err := New(smallConfig(2, 21))
		if err != nil {
			t.Fatal(err)
		}
		w.SetWorkers(workers)
		for range 20 {
			w.Advance()
		}
		return w
	}
	a, b := run(1), run(7)
	if !reflect.DeepEqual(a.PosX, b.PosX) || !reflect.DeepEqual(a.HeadY, b.HeadY) {
		t.Fatal("agent states differ between 1 and 7 workers")
	}
	for s := range a.Species() {
		if !reflect.DeepEqual(a.Trail(s).V, b.Trail(s).V) {
			t.Fatalf("trail %d differs between 1 and 7 workers", s)
		}
	}
	// Reset brings back the initial state.
	first, _ := New(smallConfig(2, 21))
	a.Reset()
	if !reflect.DeepEqual(a.PosX, first.PosX) || a.Steps != 0 || a.Trail(0).Sum() != 0 {
		t.Error("Reset does not restore the initial state")
	}
}

func TestStartLayouts(t *testing.T) {
	for _, start := range []string{StartDisc, StartRing} {
		cfg := smallConfig(1, 3)
		cfg.Width, cfg.Height, cfg.Start = 100, 100, start
		w, err := New(cfg)
		if err != nil {
			t.Fatal(err)
		}
		for i := range w.PosX {
			r := math.Hypot(float64(w.PosX[i])-50, float64(w.PosY[i])-50)
			if r > 35.01 || (start == StartRing && r < 31.49) {
				t.Fatalf("%s: agent %d at radius %v", start, i, r)
			}
		}
	}
}

func TestValidate(t *testing.T) {
	good := smallConfig(2, 1)
	if err := good.Validate(); err != nil {
		t.Fatalf("random config invalid: %v", err)
	}
	broken := []func(c *Config){
		func(c *Config) { c.Width = 4 },
		func(c *Config) { c.Agents = 0 },
		func(c *Config) { c.Species = nil; c.Coupling = nil },
		func(c *Config) { c.Species[0].Decay = 1 },
		func(c *Config) { c.Species[1].Speed = 0 },
		func(c *Config) { c.Species[0].SenseReach = 40 },
		func(c *Config) { c.Coupling = c.Coupling[:1] },
		func(c *Config) { c.Coupling[1] = []float64{1} },
		func(c *Config) { c.Coupling[0][1] = math.NaN() },
		func(c *Config) { c.Start = "spiral" },
		func(c *Config) { c.BlurRadius = 30 },
	}
	for i, breakIt := range broken {
		c := good.Clone()
		breakIt(&c)
		if c.Validate() == nil {
			t.Errorf("case %d: invalid config accepted: %+v", i, c)
		}
		if _, err := New(c); err == nil {
			t.Errorf("case %d: New accepted an invalid config", i)
		}
	}
}

func TestRandomModelRanges(t *testing.T) {
	counts := map[int]int{}
	for seed := range uint64(200) {
		c := RandomModel(seed, 1024, 1024, 1000, 0)
		counts[len(c.Species)]++
		if err := c.Validate(); err != nil {
			t.Fatal(err)
		}
		for i, s := range c.Species {
			if s.SenseAngle < minSenseAngle || s.SenseAngle > maxSenseAngle ||
				s.TurnAngle < minTurnAngle || s.TurnAngle > maxTurnAngle ||
				s.SenseReach < minSenseReach || s.SenseReach > maxSenseReach ||
				s.Speed < minSpeed || s.Speed > maxSpeed || s.Decay < minDecay || s.Decay > maxDecay {
				t.Fatalf("seed %d species %d out of range: %+v", seed, i, s)
			}
			for j, v := range c.Coupling[i] {
				if (i == j && v != 1) || (i != j && (v < -1 || v > 0.25)) {
					t.Fatalf("seed %d: attraction[%d][%d] = %v", seed, i, j, v)
				}
			}
		}
	}
	for k := 2; k <= 5; k++ {
		if counts[k] == 0 {
			t.Errorf("no random model with %d species in 200 seeds: %v", k, counts)
		}
	}
	if len(counts) != 4 {
		t.Errorf("species counts %v, want only 2 to 5", counts)
	}
	if !reflect.DeepEqual(RandomModel(7, 64, 64, 100, 3), RandomModel(7, 64, 64, 100, 3)) {
		t.Error("RandomModel is not a function of its seed")
	}
}

func TestLibrary(t *testing.T) {
	if len(LibraryNames()) != len(Library) || len(Library) == 0 {
		t.Fatal("preset names and map disagree")
	}
	for _, name := range LibraryNames() {
		p := Library[name]
		if p.Description == "" {
			t.Errorf("%s: no description", name)
		}
		for i, row := range p.Coupling {
			if row[i] != 1 {
				t.Errorf("%s: species %d follows its own trail with weight %v, want 1", name, i, row[i])
			}
		}
		c, err := NewConfig(name, 1, 96, 96, 3000, 0)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		w, err := New(c)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		w.Advance()
	}
	if _, err := NewConfig("no-such-preset", 1, 96, 96, 100, 0); err == nil {
		t.Error("unknown preset accepted")
	}
}

func TestConfigJSONRoundTrip(t *testing.T) {
	c := smallConfig(3, 99)
	data, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	var back Config
	if err := json.Unmarshal(data, &back); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(c, back) {
		t.Fatalf("round trip changed the config:\n%+v\n%+v", c, back)
	}
}

func TestRenderAndSave(t *testing.T) {
	w, err := New(smallConfig(2, 5))
	if err != nil {
		t.Fatal(err)
	}
	for range 10 {
		w.Advance()
	}
	p := Palette{Background: RGB{0, 0, 0}, Colors: []RGB{{1, 0, 0}, {0, 0, 1}}}
	img := w.Render(p, w.AutoLevels(), nil)
	if img.Rect != image.Rect(0, 0, 64, 48) {
		t.Fatalf("image bounds %v", img.Rect)
	}
	// Species 0 is red and species 1 blue on black: green stays 0, and both colours appear.
	var red, blue bool
	for i := 0; i < len(img.Pix); i += 4 {
		if img.Pix[i+1] != 0 || img.Pix[i+3] != 255 {
			t.Fatalf("pixel %d = %v", i/4, img.Pix[i:i+4])
		}
		red = red || img.Pix[i] > 128
		blue = blue || img.Pix[i+2] > 128
	}
	if !red || !blue {
		t.Error("both species should be visible")
	}
	if again := w.Render(p, w.FixedLevels(), img); again != img {
		t.Error("Render should reuse an image of the right size")
	}

	dir := t.TempDir()
	if err := SavePNG(filepath.Join(dir, "a.png"), img); err != nil {
		t.Fatal(err)
	}
	if st, err := os.Stat(filepath.Join(dir, "a.png")); err != nil || st.Size() == 0 {
		t.Fatal("PNG not written")
	}
	if err := SavePNG(filepath.Join(dir, "missing", "a.png"), img); err == nil {
		t.Error("SavePNG into a missing directory returned nil")
	}
}

func TestAutoLevels(t *testing.T) {
	w, err := New(smallConfig(1, 2))
	if err != nil {
		t.Fatal(err)
	}
	trail := w.Trail(0).V
	for i := range trail {
		trail[i] = float32(i % 1000) // uniform on 0..999
	}
	lv := w.AutoLevels()[0]
	if lv.Lo < 0 || lv.Lo > 10 || lv.Hi < 990 || lv.Hi > 999 {
		t.Errorf("levels %+v, want about the 0.5th and 99.5th percentiles of 0..999", lv)
	}
}

func TestPalette(t *testing.T) {
	rng := rand.New(rand.NewPCG(1, 1))
	for k := 1; k <= MaxSpecies; k++ {
		p := RandomPalette(rng, k)
		if len(p.Colors) != k {
			t.Fatalf("%d colours for %d species", len(p.Colors), k)
		}
		for _, c := range p.Colors {
			for _, v := range []float64{c.R, c.G, c.B} {
				if v < 0 || v > 1 {
					t.Fatalf("colour component %v", v)
				}
			}
		}
		before := append([]RGB(nil), p.Colors...)
		p.ShuffleColors(rng)
		if len(p.Colors) != len(before) {
			t.Fatal("shuffle changed the number of colours")
		}
	}
	if c := hsv(0, 1, 1); c != (RGB{1, 0, 0}) {
		t.Errorf("hsv(0, 1, 1) = %v", c)
	}
	if c := hsv(240, 1, 1); math.Abs(c.B-1) > 1e-12 || c.R > 1e-12 || c.G > 1e-12 {
		t.Errorf("hsv(240, 1, 1) = %v", c)
	}
}
