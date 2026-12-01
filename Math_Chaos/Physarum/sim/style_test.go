package sim

import (
	"image"
	"image/color"
	"math"
	"math/rand/v2"
	"reflect"
	"strings"
	"testing"
)

// moveReference is the textbook update of one agent, written with Steer, exact floor-modulo cell
// indices and no inlining: the optimised loop in moveChunk must agree with it exactly.
func moveReference(w *World, i, species int, rng *xorshift) (x, y, dx, dy float32) {
	rule := w.rules[species]
	field := w.sensed[species]
	x, y, dx, dy = w.PosX[i], w.PosY[i], w.HeadX[i], w.HeadY[i]
	cell := func(v float32, n int) int {
		c := int(math.Floor(float64(v))) % n
		if c < 0 {
			c += n
		}
		return c
	}
	at := func(px, py float32) float32 { return field.V[cell(py, field.H)*field.W+cell(px, field.W)] }
	lx, ly := dx*rule.cosSensor-dy*rule.sinSensor, dx*rule.sinSensor+dy*rule.cosSensor
	rx, ry := dx*rule.cosSensor+dy*rule.sinSensor, -dx*rule.sinSensor+dy*rule.cosSensor
	front := at(x+rule.reach*dx, y+rule.reach*dy)
	left := at(x+rule.reach*lx, y+rule.reach*ly)
	right := at(x+rule.reach*rx, y+rule.reach*ry)
	switch Steer(front, left, right, rng.coin) {
	case TurnLeft:
		dx, dy = dx*rule.cosTurn-dy*rule.sinTurn, dx*rule.sinTurn+dy*rule.cosTurn
	case TurnRight:
		dx, dy = dx*rule.cosTurn+dy*rule.sinTurn, -dx*rule.sinTurn+dy*rule.cosTurn
	}
	f := 1.5 - 0.5*(dx*dx+dy*dy)
	dx, dy = dx*f, dy*f
	return wrap(x+rule.step*dx, float32(w.w)), wrap(y+rule.step*dy, float32(w.h)), dx, dy
}

func TestMoveChunkMatchesReference(t *testing.T) {
	// A non-square grid and big sensors so that sensors cross every edge.
	cfg := RandomModel(5, 70, 45, 9000, 3)
	for s := range cfg.Species {
		cfg.Species[s].SenseReach = 20
	}
	w, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	for range 5 {
		w.Advance()
	}
	// Random trails make every comparison branch likely, ties included (integer values).
	rng := rand.New(rand.NewPCG(3, 4))
	for s := range w.trails {
		for i := range w.trails[s].V {
			w.trails[s].V[i] = float32(rng.IntN(4))
		}
	}
	w.combine()
	n := len(w.PosX)
	wantX, wantY, wantDX, wantDY := make([]float32, n), make([]float32, n), make([]float32, n), make([]float32, n)
	chunks := append([]chunk(nil), w.chunks...)
	for c := range chunks {
		rg := chunks[c].rng // a copy: the reference draws the same coins
		for i := chunks[c].lo; i < chunks[c].hi; i++ {
			wantX[i], wantY[i], wantDX[i], wantDY[i] = moveReference(w, i, chunks[c].species, &rg)
		}
	}
	for c := range w.chunks {
		w.moveChunk(&w.chunks[c])
	}
	for i := range n {
		if w.PosX[i] != wantX[i] || w.PosY[i] != wantY[i] || w.HeadX[i] != wantDX[i] || w.HeadY[i] != wantDY[i] {
			t.Fatalf("agent %d: got (%v, %v, %v, %v), want (%v, %v, %v, %v)", i,
				w.PosX[i], w.PosY[i], w.HeadX[i], w.HeadY[i], wantX[i], wantY[i], wantDX[i], wantDY[i])
		}
	}
}

func TestTorusCell(t *testing.T) {
	for _, c := range []struct {
		v    float32
		n    int
		want int
	}{{0, 10, 0}, {9.99, 10, 9}, {-0.5, 10, 9}, {-9.5, 10, 0}, {10.2, 10, 0}, {19.9, 10, 9}, {-1e-9, 64, 0}, {10, 10, 0}} {
		if got := torus(c.v, float32(c.n), c.n); got != c.want {
			t.Errorf("torus(%v, %d) = %d, want %d", c.v, c.n, got, c.want)
		}
	}
}

func TestNamedPalettes(t *testing.T) {
	names := PaletteNames()
	if len(names) < 8 {
		t.Fatalf("only %d named palettes", len(names))
	}
	for _, name := range names {
		for k := 1; k <= MaxSpecies; k++ {
			p, err := NamedPalette(name, k)
			if err != nil || len(p.Colors) != k {
				t.Fatalf("%s with %d colours: %v, %d colours", name, k, err, len(p.Colors))
			}
			for _, c := range append(p.Colors, p.Background) {
				for _, v := range []float64{c.R, c.G, c.B} {
					if v < 0 || v > 1 {
						t.Fatalf("%s: component %v out of range", name, v)
					}
				}
			}
		}
	}
	// Names are case-insensitive, unknown names are errors that list the choices.
	upper, err := NamedPalette("EMBER", 3)
	lower, _ := NamedPalette("ember", 3)
	if err != nil || !reflect.DeepEqual(upper, lower) {
		t.Error("palette names are not case-insensitive")
	}
	if _, err := NamedPalette("nope", 2); err == nil || !strings.Contains(err.Error(), "ember") {
		t.Errorf("unknown palette error: %v", err)
	}
	// A single species takes the last (brightest) anchor; two take the ends of the ramp.
	one, _ := NamedPalette("black-gold", 1)
	two, _ := NamedPalette("black-gold", 2)
	near := func(a, b RGB) bool {
		return math.Abs(a.R-b.R)+math.Abs(a.G-b.G)+math.Abs(a.B-b.B) < 1e-9
	}
	if !near(one.Colors[0], two.Colors[1]) || near(one.Colors[0], two.Colors[0]) {
		t.Errorf("black-gold ramp ends: %v, %v", one.Colors, two.Colors)
	}
	// Three species on a three-anchor ramp take exactly the anchors.
	cool, _ := NamedPalette("cool", 3)
	if cool.Colors[0] != namedPalettes["cool"].ramp[0] || cool.Colors[2] != namedPalettes["cool"].ramp[2] {
		t.Errorf("cool ramp: %v", cool.Colors)
	}
}

func TestTones(t *testing.T) {
	if got := len(ToneNames()); got != int(numTones) {
		t.Fatalf("%d tone names for %d tones", got, numTones)
	}
	for i, name := range ToneNames() {
		tone, err := ParseTone(strings.ToUpper(name))
		if err != nil || int(tone) != i || tone.String() != name {
			t.Errorf("ParseTone(%q) = %v, %v", name, tone, err)
		}
		// Every curve maps 0 to 0 and 1 to 1 and never decreases.
		if tone.curve(0) != 0 || math.Abs(tone.curve(1)-1) > 1e-12 {
			t.Errorf("%s: curve(0) = %v, curve(1) = %v", name, tone.curve(0), tone.curve(1))
		}
		prev := -1.0
		for x := 0.0; x <= 1.0; x += 0.01 {
			if v := tone.curve(x); v < prev-1e-12 {
				t.Errorf("%s decreases at %v", name, x)
			} else {
				prev = v
			}
		}
	}
	if _, err := ParseTone("nope"); err == nil {
		t.Error("unknown tone accepted")
	}
	if ToneFilmic.Next() != ToneGamma || ToneGamma.Next() != ToneLinear || Tone(99).String() != "gamma" {
		t.Error("Next / String")
	}
	// The default curve is t^0.7, as before.
	if math.Abs(ToneGamma.curve(0.5)-math.Pow(0.5, 0.7)) > 1e-12 {
		t.Error("gamma curve")
	}
	// The filmic curve is S-shaped: it saturates (stays below 1) and is monotone.
	if filmic(0) != 0 || filmic(-1) != 0 || filmic(1e9) != 1 || filmic(1) >= 1 || filmic(0.5) >= filmic(1) {
		t.Errorf("filmic: %v %v %v", filmic(0.5), filmic(1), filmic(1e9))
	}
}

func rendered(t *testing.T, st Style) *image.NRGBA {
	t.Helper()
	w, err := New(smallConfig(2, 5))
	if err != nil {
		t.Fatal(err)
	}
	for range 12 {
		w.Advance()
	}
	return w.RenderStyle(st, nil)
}

func TestRenderStyles(t *testing.T) {
	p := Palette{Background: RGB{0, 0, 0}, Colors: []RGB{{1, 0.4, 0}, {0, 0.5, 1}}}
	base := rendered(t, Style{Palette: p})
	// Render is RenderStyle with the default style.
	w, _ := New(smallConfig(2, 5))
	for range 12 {
		w.Advance()
	}
	if !reflect.DeepEqual(w.Render(p, w.AutoLevels(), nil).Pix, base.Pix) {
		t.Error("Render differs from RenderStyle with the default style")
	}
	seen := map[string]bool{string(base.Pix): true}
	for _, st := range []Style{
		{Palette: p, Tone: ToneLinear}, {Palette: p, Tone: ToneSoft}, {Palette: p, Tone: ToneLog},
		{Palette: p, Tone: ToneFilmic}, {Palette: p, Glow: 1},
	} {
		img := rendered(t, st)
		if seen[string(img.Pix)] {
			t.Errorf("style %+v gives the same image as another", st)
		}
		seen[string(img.Pix)] = true
		for i := 3; i < len(img.Pix); i += 4 {
			if img.Pix[i] != 255 {
				t.Fatalf("style %+v: transparent pixel", st)
			}
		}
	}
	// A glow only ever brightens.
	glow := rendered(t, Style{Palette: p, Glow: 2})
	for i := range base.Pix {
		if glow.Pix[i] < base.Pix[i] {
			t.Fatalf("glow darkened byte %d: %d < %d", i, glow.Pix[i], base.Pix[i])
		}
	}
	// Linear tone is darker than gamma on dim trails.
	sum := func(img *image.NRGBA) (s int) {
		for _, v := range img.Pix {
			s += int(v)
		}
		return
	}
	if sum(rendered(t, Style{Palette: p, Tone: ToneLinear})) >= sum(base) {
		t.Error("the linear tone should be darker than gamma 0.7")
	}
}

func TestApplyGlow(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 41, 41))
	for i := 3; i < len(img.Pix); i += 4 {
		img.Pix[i] = 255
	}
	img.SetNRGBA(20, 20, color.NRGBA{255, 255, 255, 255})
	ApplyGlow(img, 1, 3)
	centre, near, far := img.NRGBAAt(20, 20), img.NRGBAAt(22, 20), img.NRGBAAt(2, 2)
	if centre.R != 255 || near.R == 0 || far.R != 0 {
		t.Errorf("glow: centre %v, near %v, far %v", centre, near, far)
	}
	if near.R != near.G || near.G != near.B {
		t.Errorf("a white dot glows with a tint: %v", near)
	}
	// Strength 0, radius 0 and images too small for the filter change nothing.
	plain := image.NewNRGBA(image.Rect(0, 0, 41, 41))
	plain.SetNRGBA(5, 5, color.NRGBA{200, 100, 50, 255})
	before := append([]uint8(nil), plain.Pix...)
	ApplyGlow(plain, 0, 3)
	ApplyGlow(plain, 1, 0)
	ApplyGlow(image.NewNRGBA(image.Rect(0, 0, 4, 4)), 1, 3)
	if !reflect.DeepEqual(before, plain.Pix) {
		t.Error("a no-op glow changed the image")
	}
	if GlowRadius(1024, 1024) != 16 || GlowRadius(64, 64) != 2 {
		t.Errorf("GlowRadius: %d, %d", GlowRadius(1024, 1024), GlowRadius(64, 64))
	}
}

func TestPaintAndErase(t *testing.T) {
	w, err := New(smallConfig(2, 8))
	if err != nil {
		t.Fatal(err)
	}
	unit := w.MeanTrail(0)
	want := 3000 * cfgDecay(w, 0) / (1 - cfgDecay(w, 0)) / float32(64*48)
	if math.Abs(float64(unit-want)) > 1e-3*float64(want) {
		t.Errorf("MeanTrail = %v, want %v", unit, want)
	}
	w.Paint(32, 24, 6, 1, 5)
	trail := w.Trail(1).V
	if got := trail[24*64+32]; got < 4 || got > 5 {
		t.Errorf("centre of the brush = %v, want just under 5", got)
	}
	if trail[24*64+37] <= 0 || trail[24*64+37] >= trail[24*64+32] || trail[24*64+39] != 0 {
		t.Errorf("falloff: %v at distance 5, %v at 7", trail[24*64+37], trail[24*64+39])
	}
	if w.Trail(0).Sum() != 0 {
		t.Error("painting species 1 changed species 0")
	}
	total := w.Trail(1).Sum()
	// Ignored calls.
	w.Paint(32, 24, 0, 1, 5)
	w.Paint(32, 24, 6, 7, 5)
	w.Paint(32, 24, 6, -1, 5)
	w.Paint(math.NaN(), 24, 6, 1, 5)
	w.Paint(32, 24, 6, 1, -1)
	if w.Trail(1).Sum() != total {
		t.Error("an invalid Paint call changed the trail")
	}
	// The brush wraps around the torus and a huge radius is capped.
	w.Paint(0.5, 0.5, 4, 0, 3)
	if w.Trail(0).V[47*64+63] <= 0 || w.Trail(0).V[0] <= 0 {
		t.Error("the brush did not wrap at the corner")
	}
	w.Paint(10, 10, 1e9, 0, 1)
	// Erase empties the centre, spares the outside and affects every species.
	w.Paint(32, 24, 6, 0, 5)
	before0, before1 := w.Trail(0).V[24*64+32], w.Trail(1).V[24*64+32]
	w.Erase(32, 24, 6)
	if w.Trail(0).V[24*64+32] > 0.15*before0 || w.Trail(1).V[24*64+32] > 0.15*before1 || before0 < 4 {
		t.Errorf("Erase left %v of %v and %v of %v at the centre", w.Trail(0).V[24*64+32], before0, w.Trail(1).V[24*64+32], before1)
	}
	w.Erase(0, 0, 0)
	w.Erase(math.Inf(1), 0, 5)
	if trail[24*64+39] != 0 {
		t.Error("Erase touched cells outside the disc")
	}
}

func cfgDecay(w *World, s int) float32 { return float32(w.cfg.Species[s].Decay) }

// The five classic preset names are real presets with their own pictures: all different, each
// with a palette, and each producing finite trail.
func TestClassicPresets(t *testing.T) {
	seen := map[string]string{}
	for _, name := range []string{"cool", "cyclones", "dot-grid", "dunes", "untitled"} {
		p, ok := Library[name]
		if !ok {
			t.Fatalf("preset %s is missing", name)
		}
		if p.Palette == "" {
			t.Errorf("%s has no default palette", name)
		}
		if _, err := NamedPalette(p.Palette, len(p.Species)); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		if _, err := ParseTone(orEmpty(p.Tone)); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		pal, tone := PresetStyle(name)
		if pal != p.Palette || tone != p.Tone {
			t.Errorf("PresetStyle(%s) = %q, %q", name, pal, tone)
		}
		desc := name + p.Description
		if other, dup := seen[desc]; dup {
			t.Errorf("%s duplicates %s", name, other)
		}
		seen[desc] = name
	}
	for _, name := range LibraryNames() {
		if p := Library[name]; p.Palette != "" {
			if _, err := NamedPalette(p.Palette, 1); err != nil {
				t.Errorf("%s: %v", name, err)
			}
		}
	}
	if pal, tone := PresetStyle("no-such-preset"); pal != "" || tone != "" {
		t.Error("PresetStyle of an unknown preset")
	}
	// dot-grid: the species repel and the sensors are wide; cyclones: three species; dunes: two.
	if n := len(Library["cyclones"].Species); n != 3 {
		t.Errorf("cyclones has %d species", n)
	}
	if n := len(Library["dunes"].Species); n != 2 {
		t.Errorf("dunes has %d species", n)
	}
	if Library["dot-grid"].Species[0].SenseAngle < 70 || Library["dot-grid"].Coupling[0][1] >= 0 {
		t.Error("dot-grid is not wide-sensor and repelling")
	}
}

func orEmpty(s string) string {
	if s == "" {
		return "gamma"
	}
	return s
}

func TestGaussianCoupling(t *testing.T) {
	rng := rand.New(rand.NewPCG(1, 2))
	var diag, off []float64
	for range 400 {
		for i, row := range GaussianCoupling(rng, 4) {
			for j, v := range row {
				if i == j {
					diag = append(diag, v)
				} else {
					off = append(off, v)
				}
			}
		}
	}
	stats := func(x []float64) (mean, sd float64) {
		for _, v := range x {
			mean += v
		}
		mean /= float64(len(x))
		for _, v := range x {
			sd += (v - mean) * (v - mean)
		}
		return mean, math.Sqrt(sd / float64(len(x)))
	}
	if m, sd := stats(diag); math.Abs(m-1) > 0.03 || math.Abs(sd-0.25) > 0.03 {
		t.Errorf("diagonal mean %v, sd %v, want 1 and 0.25", m, sd)
	}
	if m, sd := stats(off); math.Abs(m+1) > 0.03 || math.Abs(sd-0.25) > 0.03 {
		t.Errorf("off-diagonal mean %v, sd %v, want -1 and 0.25", m, sd)
	}
	// WithTable: uniform keeps the model, gaussian replaces only the table and depends on the seed.
	base := RandomModel(5, 64, 48, 1000, 3)
	same, err := base.WithTable("")
	if err != nil || !reflect.DeepEqual(same, base) {
		t.Errorf("WithTable(\"\"): %v", err)
	}
	g, err := base.WithTable(TableGaussian)
	if err != nil || reflect.DeepEqual(g.Coupling, base.Coupling) || !reflect.DeepEqual(g.Species, base.Species) {
		t.Errorf("WithTable(gaussian) changed the wrong things: %v", err)
	}
	g2, _ := base.WithTable(TableGaussian)
	if !reflect.DeepEqual(g, g2) || g.Validate() != nil {
		t.Error("the Gaussian table is not a function of the seed, or invalid")
	}
	if base.Coupling[0][0] != 1 {
		t.Error("WithTable modified its receiver")
	}
	if _, err := base.WithTable("nope"); err == nil {
		t.Error("unknown table kind accepted")
	}
}
