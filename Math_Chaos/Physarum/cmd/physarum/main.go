// Command physarum renders Physarum transport-network simulations to PNG images.
//
//	go run ./cmd/physarum                          one random model, 1024x1024, 4 194 304 agents
//	go run ./cmd/physarum -preset cells -seed 7    a named preset
//	go run ./cmd/physarum -count 0                 random models until interrupted
//
// Every image is written with a JSON file of its configuration next to it; -config renders
// such a file again.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ibra-kdbra/Math-Problems/Math_Chaos/Physarum/sim"
)

type options struct {
	width, height int
	agents        int
	iterations    int
	species       int
	preset        string
	configFile    string
	seed          uint64
	count         int
	outDir        string
	frames        int
	autoLevel     bool
	quiet         bool
}

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "physarum:", err)
		os.Exit(1)
	}
}

func parse(args []string, stderr io.Writer) (options, map[string]bool, error) {
	var o options
	fs := flag.NewFlagSet("physarum", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fs.IntVar(&o.width, "width", 1024, "grid and image width in cells")
	fs.IntVar(&o.height, "height", 1024, "grid and image height in cells")
	fs.IntVar(&o.agents, "agents", 1<<22, "number of agents")
	fs.IntVar(&o.iterations, "iters", 400, "simulation steps per image")
	fs.IntVar(&o.species, "species", 0, "number of random species, 1 to 8 (0: random 2 to 5)")
	fs.StringVar(&o.preset, "preset", "", "named preset instead of random species: "+strings.Join(sim.LibraryNames(), ", "))
	fs.StringVar(&o.configFile, "config", "", "render the configuration in this JSON file (as written next to every image)")
	fs.Uint64Var(&o.seed, "seed", 0, "random seed (0: from the clock); image n uses seed+n")
	fs.IntVar(&o.count, "count", 1, "number of images (0: until interrupted)")
	fs.StringVar(&o.outDir, "out", ".", "output directory")
	fs.IntVar(&o.frames, "frames", 0, "also save every n-th step as a numbered frame (0: off)")
	fs.BoolVar(&o.autoLevel, "autolevel", true, "scale each species' brightness to its 0.5 and 99.5 percentiles")
	fs.BoolVar(&o.quiet, "q", false, "print only the names of the written files")
	if err := fs.Parse(args); err != nil {
		return o, nil, err
	}
	if fs.NArg() > 0 {
		return o, nil, fmt.Errorf("unexpected argument %q", fs.Arg(0))
	}
	set := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { set[f.Name] = true })
	switch {
	case o.iterations < 1:
		return o, nil, errors.New("-iters must be at least 1")
	case o.count < 0:
		return o, nil, errors.New("-count must not be negative")
	case o.frames < 0:
		return o, nil, errors.New("-frames must not be negative")
	case o.species < 0 || o.species > sim.MaxSpecies:
		return o, nil, fmt.Errorf("-species must be 0 to %d", sim.MaxSpecies)
	case o.preset != "" && o.configFile != "":
		return o, nil, errors.New("use either -preset or -config")
	}
	if o.seed == 0 && !set["seed"] {
		o.seed = uint64(time.Now().UnixNano()) & (1<<53 - 1)
	}
	return o, set, nil
}

// buildConfig returns the configuration of image n.
func buildConfig(o options, set map[string]bool, n int) (sim.Config, error) {
	seed := o.seed + uint64(n)
	switch {
	case o.configFile != "":
		data, err := os.ReadFile(o.configFile)
		if err != nil {
			return sim.Config{}, err
		}
		var c sim.Config
		if err := json.Unmarshal(data, &c); err != nil {
			return sim.Config{}, fmt.Errorf("%s: %w", o.configFile, err)
		}
		// Flags given explicitly override the file.
		if set["width"] {
			c.Width = o.width
		}
		if set["height"] {
			c.Height = o.height
		}
		if set["agents"] {
			c.Agents = o.agents
		}
		if set["seed"] {
			c.Seed = seed
		} else {
			c.Seed += uint64(n) // image n of the file's seed
		}
		return c, c.Validate()
	default:
		return sim.NewConfig(o.preset, seed, o.width, o.height, o.agents, o.species)
	}
}

// ensureWritable fails early, before minutes of simulation, if dir cannot take new files.
func ensureWritable(dir string) error {
	f, err := os.CreateTemp(dir, ".physarum-write-test-*")
	if err != nil {
		return fmt.Errorf("output directory not writable: %w", err)
	}
	name := f.Name()
	f.Close()
	return os.Remove(name)
}

func run(args []string, stdout io.Writer) error {
	o, set, err := parse(args, os.Stderr)
	if errors.Is(err, flag.ErrHelp) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := ensureWritable(o.outDir); err != nil {
		return err
	}
	for n := 0; o.count == 0 || n < o.count; n++ {
		cfg, err := buildConfig(o, set, n)
		if err != nil {
			return err
		}
		if _, err := renderImage(cfg, o, stdout); err != nil {
			return err
		}
	}
	return nil
}

// renderImage simulates one model and writes its PNG and JSON files; it returns the PNG path.
func renderImage(cfg sim.Config, o options, stdout io.Writer) (string, error) {
	base := filepath.Join(o.outDir, fmt.Sprintf("physarum-%d", cfg.Seed))
	if o.preset != "" {
		base = filepath.Join(o.outDir, fmt.Sprintf("physarum-%s-%d", o.preset, cfg.Seed))
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return "", err
	}
	if !o.quiet {
		fmt.Fprintf(stdout, "%s.png: %d species, %d agents, %dx%d, %d steps\n%s\n",
			base, len(cfg.Species), cfg.Agents, cfg.Width, cfg.Height, o.iterations, data)
	}
	world, err := sim.New(cfg)
	if err != nil {
		return "", err
	}
	palette := sim.RandomPalette(rand.New(rand.NewPCG(cfg.Seed, 0xc0105)), len(cfg.Species))
	levels := func() []sim.Levels {
		if o.autoLevel {
			return world.AutoLevels()
		}
		return world.FixedLevels()
	}

	start := time.Now()
	for world.Steps < o.iterations {
		world.Advance()
		if o.frames > 0 && world.Steps%o.frames == 0 {
			frame := fmt.Sprintf("%s-frame%05d.png", base, world.Steps)
			if err := sim.SavePNG(frame, world.Render(palette, levels(), nil)); err != nil {
				return "", err
			}
		}
	}
	path := base + ".png"
	if err := sim.SavePNG(path, world.Render(palette, levels(), nil)); err != nil {
		return "", err
	}
	if err := os.WriteFile(base+".json", append(data, '\n'), 0o644); err != nil {
		return "", err
	}
	if o.quiet {
		fmt.Fprintln(stdout, path)
	} else {
		fmt.Fprintf(stdout, "wrote %s and %s.json in %.1f s\n", path, base, time.Since(start).Seconds())
	}
	return path, nil
}
