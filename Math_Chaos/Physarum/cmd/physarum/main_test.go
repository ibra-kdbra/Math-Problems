package main

import (
	"bytes"
	"encoding/json"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

func TestParseDefaults(t *testing.T) {
	o, set, err := parse(nil, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if o.width != 1024 || o.height != 1024 || o.agents != 1<<22 || o.iterations != 400 || o.count != 1 ||
		o.outDir != "." || !o.autoLevel || o.seed == 0 || len(set) != 0 || o.names != "timestamp" || o.glow != 0 {
		t.Errorf("defaults: %+v (set %v)", o, set)
	}
	for _, bad := range [][]string{
		{"-iters", "0"}, {"-count", "-1"}, {"-frames", "-2"}, {"-species", "9"},
		{"-preset", "network", "-config", "x.json"}, {"stray"}, {"-names", "other"}, {"-table", "other"}, {"-glow", "9"}, {"-glow", "-1"},
		{"-palette", "no-such"}, {"-tone", "no-such"}, {"-preset", "no-such"},
	} {
		if _, _, err := parse(bad, io.Discard); err == nil {
			t.Errorf("%v accepted", bad)
		}
	}
}

func TestEnsureWritable(t *testing.T) {
	dir := t.TempDir()
	if err := ensureWritable(dir); err != nil {
		t.Fatalf("ensureWritable(%s) = %v", dir, err)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 0 {
		t.Errorf("ensureWritable left %d file(s) behind", len(entries))
	}
	if err := ensureWritable(filepath.Join(dir, "missing")); err == nil {
		t.Error("a missing directory was reported writable")
	}
}

func small(dir string, extra ...string) []string {
	return append([]string{"-width", "64", "-height", "48", "-agents", "3000", "-iters", "15", "-out", dir, "-q"}, extra...)
}

// One run writes a PNG of the grid's size and a JSON file of its configuration; rendering that
// JSON file again gives the same image byte for byte.
func TestRenderAndReproduce(t *testing.T) {
	dir := t.TempDir()
	var out bytes.Buffer
	if err := run(small(dir, "-seed", "77", "-species", "2", "-names", "seed"), &out); err != nil {
		t.Fatal(err)
	}
	pngPath := filepath.Join(dir, "physarum-77.png")
	if strings.TrimSpace(out.String()) != pngPath {
		t.Errorf("printed %q, want %q", out.String(), pngPath)
	}
	first, err := os.ReadFile(pngPath)
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(first))
	if err != nil {
		t.Fatalf("output is not a PNG: %v", err)
	}
	if b := img.Bounds(); b.Dx() != 64 || b.Dy() != 48 {
		t.Errorf("image is %dx%d, want 64x48", b.Dx(), b.Dy())
	}
	data, err := os.ReadFile(filepath.Join(dir, "physarum-77.json"))
	if err != nil {
		t.Fatal(err)
	}
	var cfg sim.Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		t.Fatal(err)
	}
	if want := sim.RandomModel(77, 64, 48, 3000, 2); !reflect.DeepEqual(cfg, want) {
		t.Errorf("JSON config %+v, want %+v", cfg, want)
	}

	again := t.TempDir()
	if err := run([]string{"-config", filepath.Join(dir, "physarum-77.json"), "-iters", "15", "-out", again, "-q", "-names", "seed"}, io.Discard); err != nil {
		t.Fatal(err)
	}
	second, err := os.ReadFile(filepath.Join(again, "physarum-77.png"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(first, second) {
		t.Error("rendering the saved configuration gave a different image")
	}
}

func TestPresetCountAndFrames(t *testing.T) {
	dir := t.TempDir()
	if err := run(small(dir, "-preset", "maze", "-seed", "5", "-count", "2", "-frames", "5", "-names", "seed"), io.Discard); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{
		"physarum-maze-5.png", "physarum-maze-5.json", "physarum-maze-6.png", "physarum-maze-6.json",
		"physarum-maze-5-frame00005.png", "physarum-maze-5-frame00010.png", "physarum-maze-5-frame00015.png",
	} {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Errorf("missing %s", name)
		}
	}
}

func TestErrorsAreReported(t *testing.T) {
	dir := t.TempDir()
	if err := run(small(filepath.Join(dir, "missing")), io.Discard); err == nil {
		t.Error("an unwritable output directory was not reported")
	}
	if err := run(small(dir, "-preset", "no-such-preset"), io.Discard); err == nil {
		t.Error("an unknown preset was not reported")
	}
	bad := filepath.Join(dir, "bad.json")
	os.WriteFile(bad, []byte(`{"width": 64}`), 0o644)
	if err := run([]string{"-config", bad, "-out", dir}, io.Discard); err == nil {
		t.Error("an invalid configuration file was not reported")
	}
}

// By default an image is out<unix time>.png with out<unix time>.json beside it; a second image
// written in the same second gets a numbered name instead of overwriting the first.
func TestTimestampNames(t *testing.T) {
	dir := t.TempDir()
	var out bytes.Buffer
	if err := run(small(dir, "-count", "3", "-seed", "9"), &out); err != nil {
		t.Fatal(err)
	}
	pattern := regexp.MustCompile(`^out\d+(-\d+)?\.(png|json)$`)
	entries, _ := os.ReadDir(dir)
	var pngs int
	for _, e := range entries {
		if !pattern.MatchString(e.Name()) {
			t.Errorf("unexpected file %s", e.Name())
		}
		if strings.HasSuffix(e.Name(), ".png") {
			pngs++
		}
	}
	if pngs != 3 || len(entries) != 6 {
		t.Errorf("%d PNGs and %d files, want 3 and 6 (names must not collide)", pngs, len(entries))
	}
	for _, line := range strings.Fields(out.String()) {
		if _, err := os.Stat(line); err != nil {
			t.Errorf("printed name %s: %v", line, err)
		}
	}
	// outputBase never returns an existing name.
	cfg := sim.RandomModel(1, 64, 48, 100, 1)
	now := time.Unix(1700000000, 0)
	o := options{outDir: dir, names: "timestamp"}
	first := outputBase(o, cfg, now)
	if first != filepath.Join(dir, "out1700000000") {
		t.Errorf("first name %s", first)
	}
	os.WriteFile(first+".png", nil, 0o644)
	if second := outputBase(o, cfg, now); second != filepath.Join(dir, "out1700000000-2") {
		t.Errorf("second name %s", second)
	}
	if got := outputBase(options{outDir: dir, names: "seed", preset: "dunes"}, cfg, now); got != filepath.Join(dir, "physarum-dunes-1") {
		t.Errorf("seed name %s", got)
	}
}

// The five classic preset names work from the command line, take their default palette, and the
// style flags change the picture.
func TestPresetNamesAndStyle(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"cool", "cyclones", "dot-grid", "dunes", "untitled"} {
		if err := run(small(dir, "-preset", name, "-seed", "3", "-names", "seed"), io.Discard); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if _, err := os.Stat(filepath.Join(dir, "physarum-"+name+"-3.png")); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	read := func(args ...string) []byte {
		d := t.TempDir()
		a := append(small(d, "-preset", "network", "-seed", "4", "-names", "seed"), args...)
		if err := run(a, io.Discard); err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(filepath.Join(d, "physarum-network-4.png"))
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	base := read()
	for _, extra := range [][]string{{"-palette", "ember"}, {"-tone", "filmic"}, {"-tone", "log"}, {"-glow", "1.5"}} {
		if bytes.Equal(base, read(extra...)) {
			t.Errorf("%v did not change the image", extra)
		}
	}
	if !bytes.Equal(read("-palette", "ember"), read("-palette", "EMBER")) {
		t.Error("palette names are not case-insensitive")
	}
	if !bytes.Equal(read("-palette", "ember", "-tone", "gamma"), read("-palette", "ember")) {
		t.Error("gamma is not the default tone of the network preset")
	}
}

func TestSummary(t *testing.T) {
	text := summary(sim.RandomModel(3, 64, 64, 100, 3))
	if len(regexp.MustCompile(`(?m)^  species \d:`).FindAllString(text, -1)) != 3 || !strings.Contains(text, "attraction table") {
		t.Errorf("summary:\n%s", text)
	}
}

// -table gaussian draws the attraction table of random models from normal distributions, and the
// JSON file records it; presets are not affected.
func TestTableFlag(t *testing.T) {
	read := func(args ...string) sim.Config {
		d := t.TempDir()
		if err := run(small(d, append([]string{"-seed", "21", "-species", "3", "-names", "seed"}, args...)...), io.Discard); err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(filepath.Join(d, "physarum-21.json"))
		if err != nil {
			data, err = os.ReadFile(filepath.Join(d, "physarum-network-21.json"))
		}
		if err != nil {
			t.Fatal(err)
		}
		var cfg sim.Config
		if err := json.Unmarshal(data, &cfg); err != nil {
			t.Fatal(err)
		}
		return cfg
	}
	uniform, gauss := read(), read("-table", "gaussian")
	if !reflect.DeepEqual(uniform.Species, gauss.Species) || reflect.DeepEqual(uniform.Coupling, gauss.Coupling) {
		t.Error("-table gaussian should change only the coupling table")
	}
	if uniform.Coupling[0][0] != 1 || gauss.Coupling[0][0] == 1 {
		t.Errorf("diagonals: uniform %v, gaussian %v", uniform.Coupling[0][0], gauss.Coupling[0][0])
	}
	if p := read("-preset", "network", "-table", "gaussian"); !reflect.DeepEqual(p.Coupling, [][]float64{{1}}) {
		t.Errorf("a preset's table was replaced: %v", p.Coupling)
	}
}
