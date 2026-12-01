package main

import (
	"bytes"
	"errors"
	"flag"
	"image"
	"image/color"
	"io"
	"math"
	"strings"
	"testing"
	"unicode"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

func TestParseOptions(t *testing.T) {
	o, err := parseOptions(nil, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if o.size != 512 || o.agents != 1<<20 || o.steps != 1 || o.frames != 0 || o.preset != "" || o.seed == 0 {
		t.Errorf("defaults: %+v", o)
	}
	o, err = parseOptions([]string{"-preset", "network", "-seed", "42", "-frames", "10", "-size", "256"}, io.Discard)
	if err != nil || o.preset != "network" || o.seed != 42 || o.frames != 10 || o.size != 256 {
		t.Errorf("parsed %+v, %v", o, err)
	}
	for _, bad := range [][]string{
		{"-preset", "no-such-preset"},
		{"-steps", "0"},
		{"-frames", "-1"},
		{"extra"},
		{"-unknown"},
	} {
		if _, err := parseOptions(bad, io.Discard); err == nil {
			t.Errorf("%v accepted", bad)
		}
	}
	if _, err := parseOptions([]string{"-h"}, io.Discard); !errors.Is(err, flag.ErrHelp) {
		t.Errorf("-h: %v, want flag.ErrHelp", err)
	}
}

func TestStyleOptions(t *testing.T) {
	o, err := parseOptions([]string{"-palette", "Ember", "-tone", "filmic", "-glow", "-hud=false"}, io.Discard)
	if err != nil || o.palette != "Ember" || o.tone != "filmic" || !o.glow || o.hud {
		t.Errorf("parsed %+v, %v", o, err)
	}
	if o, _ := parseOptions(nil, io.Discard); !o.hud || o.glow {
		t.Errorf("defaults: hud %v, glow %v", o.hud, o.glow)
	}
	for _, bad := range [][]string{{"-palette", "no-such"}, {"-tone", "no-such"}, {"-table", "no-such"}} {
		if _, err := parseOptions(bad, io.Discard); err == nil {
			t.Errorf("%v accepted", bad)
		}
	}
	// The five classic preset names, and all the new ones, are accepted.
	for _, name := range sim.LibraryNames() {
		if _, err := parseOptions([]string{"-preset", name}, io.Discard); err != nil {
			t.Errorf("preset %s: %v", name, err)
		}
	}
	for _, name := range []string{"cool", "cyclones", "dot-grid", "dunes", "untitled"} {
		if _, ok := sim.Library[name]; !ok {
			t.Errorf("preset %s missing", name)
		}
	}
}

func TestPresetCycle(t *testing.T) {
	cycle := presetCycle()
	if cycle[0] != "" || len(cycle) != len(sim.Library)+1 {
		t.Fatalf("cycle %v", cycle)
	}
	if presetLabel(cycle[0]) != "random" || presetLabel("dunes") != "dunes" {
		t.Error("labels")
	}
	n := len(cycle)
	for _, c := range []struct{ i, d, want int }{{0, -1, n - 1}, {n - 1, 1, 0}, {3, 2, 5}, {2, -5, n - 3}, {4, 0, 4}, {1, n * 3, 1}} {
		if got := stepIndex(c.i, c.d, n); got != c.want {
			t.Errorf("stepIndex(%d, %d, %d) = %d, want %d", c.i, c.d, n, got, c.want)
		}
	}
}

func TestHelpTextHasGlyphs(t *testing.T) {
	for _, r := range helpText + statusLine("dunes", 1, 2, 3, true, "random", sim.ToneFilmic, true, 0) {
		if r == '\n' {
			continue
		}
		if _, ok := glyphs[unicode.ToUpper(r)]; !ok {
			t.Errorf("no glyph for %q", r)
		}
	}
	for r, g := range glyphs {
		for _, row := range g {
			if len(row) != glyphW || strings.Trim(row, "#.") != "" {
				t.Errorf("glyph %q: bad row %q", r, row)
			}
		}
	}
	// The help lists every action's key.
	for _, key := range []string{"SPACE", "NEXT PRESET", "PREVIOUS PRESET", "PAUSE", "PALETTE", "TONE", "GLOW", "AUTO-LEVEL", "SAVE", "QUIT", "BRUSH"} {
		if !strings.Contains(helpText, key) {
			t.Errorf("help does not mention %s", key)
		}
	}
}

func TestDrawText(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 40, 20))
	white := color.NRGBA{255, 255, 255, 255}
	drawText(img, 1, 1, 1, "A", white)
	lit := 0
	for i := 0; i < len(img.Pix); i += 4 {
		if img.Pix[i] == 255 {
			lit++
		}
	}
	if lit != 18 { // the letter A has 18 lit pixels in the 5x7 font
		t.Errorf("A lights %d pixels, want 18", lit)
	}
	// Scale 2 quadruples it; drawing outside the image clips instead of panicking.
	img2 := image.NewNRGBA(image.Rect(0, 0, 40, 20))
	drawText(img2, -5, -3, 2, "AB\nC", white)
	drawText(img2, 35, 15, 3, "WWW", white)
	if w, h := textSize("AB\nC", 2); w != 22 || h != 32 {
		t.Errorf("textSize = %dx%d, want 22x32", w, h)
	}
	// An unknown rune draws a box, lower case draws as upper case.
	a, b := image.NewNRGBA(image.Rect(0, 0, 10, 10)), image.NewNRGBA(image.Rect(0, 0, 10, 10))
	drawText(a, 0, 0, 1, "q", white)
	drawText(b, 0, 0, 1, "Q", white)
	if !bytes.Equal(a.Pix, b.Pix) {
		t.Error("lower case differs from upper case")
	}
	drawPanel(img, 0, 0, 1, "HI", white)
	if img.Pix[3] != 255 {
		t.Error("panel left transparent pixels")
	}
}

func TestFitScale(t *testing.T) {
	if s := fitScale(helpText, 512, 2); s != 1 {
		t.Errorf("the help does not fit a 512 picture at scale 2, got %d", s)
	}
	if s := fitScale(helpText, 1024, 4); s != 3 {
		t.Errorf("fitScale at 1024 = %d, want 3", s)
	}
	if s := fitScale(helpText, 10, 4); s != 1 {
		t.Errorf("fitScale in a tiny picture = %d, want 1", s)
	}
	for _, side := range []int{512, 1024} { // (a picture smaller than 280 cells clips the help)
		s := fitScale(helpText, side, max(1, side/256))
		if w, h := textSize(helpText, s); w+6*s > side || h+6*s > side {
			t.Errorf("help at scale %d overflows a %d picture (%dx%d)", s, side, w, h)
		}
	}
}

func TestCursorToGrid(t *testing.T) {
	// A 600 x 400 window shows the square grid on its central 400 x 400 part.
	if _, _, ok := cursorToGrid(50, 200, 600, 400, 512); ok {
		t.Error("a point in the letterbox maps to the grid")
	}
	x, y, ok := cursorToGrid(300, 200, 600, 400, 512)
	if !ok || math.Abs(x-256) > 1e-9 || math.Abs(y-256) > 1e-9 {
		t.Errorf("centre maps to (%v, %v, %v)", x, y, ok)
	}
	x, y, ok = cursorToGrid(100, 0, 600, 400, 512)
	if !ok || x != 0 || y != 0 {
		t.Errorf("top-left corner maps to (%v, %v, %v)", x, y, ok)
	}
	if _, _, ok := cursorToGrid(500, 200, 600, 400, 512); ok {
		t.Error("the right edge belongs to the letterbox")
	}
	if _, _, ok := cursorToGrid(1, 1, 0, 0, 512); ok {
		t.Error("an empty window maps to the grid")
	}
	if r := clampRadius(0.1, 512); r != 2 {
		t.Errorf("radius floor %v", r)
	}
	if r := clampRadius(1e9, 512); r != 64 {
		t.Errorf("radius cap %v", r)
	}
}

func TestStatusLine(t *testing.T) {
	text := statusLine("", 42, 100, 59.6, true, "ember", sim.ToneLog, true, 1)
	for _, want := range []string{"RANDOM", "SEED 42", "STEP 100", "60 FPS", "PAUSED", "EMBER", "LOG", "GLOW", "BRUSH 2"} {
		if !strings.Contains(text, want) {
			t.Errorf("status %q lacks %q", text, want)
		}
	}
}
