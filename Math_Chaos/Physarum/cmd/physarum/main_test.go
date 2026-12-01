package main

import (
	"bytes"
	"encoding/json"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

func TestParseDefaults(t *testing.T) {
	o, set, err := parse(nil, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if o.width != 1024 || o.height != 1024 || o.agents != 1<<22 || o.iterations != 400 || o.count != 1 ||
		o.outDir != "." || !o.autoLevel || o.seed == 0 || len(set) != 0 {
		t.Errorf("defaults: %+v (set %v)", o, set)
	}
	for _, bad := range [][]string{
		{"-iters", "0"}, {"-count", "-1"}, {"-frames", "-2"}, {"-species", "9"},
		{"-preset", "network", "-config", "x.json"}, {"stray"},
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
	if err := run(small(dir, "-seed", "77", "-species", "2"), &out); err != nil {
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
	if err := run([]string{"-config", filepath.Join(dir, "physarum-77.json"), "-iters", "15", "-out", again, "-q"}, io.Discard); err != nil {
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
	if err := run(small(dir, "-preset", "maze", "-seed", "5", "-count", "2", "-frames", "5"), io.Discard); err != nil {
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
